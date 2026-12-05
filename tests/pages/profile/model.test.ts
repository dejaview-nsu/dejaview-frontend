import { allSettled, scopeBind } from "effector";
import { describe, expect, it, vi } from "vitest";

import {
  $$changePassword,
  $$profile,
  $$profileLists,
  $$signOutDialog,
  $$userProfile,
  tabSelected,
} from "@/pages/profile/model";

import { $$listRemoval } from "@/features/movie-lists";

import { $$session } from "@/entities/session";

import { type Transport } from "@/shared/api";
import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { router, routes } from "@/shared/routes";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { createTestMockStorage, sessionInfo, setupSessionScope } from "../../session-scope";

const setupProfile = async () => {
  const storage = createTestMockStorage();

  storage.set(MOCK_STORAGE_KEYS.session, "authenticated");

  const transport = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const context = await setupSessionScope({ authenticated: true, transport });

  await allSettled(routes.profile.open, { scope: context.scope, params: undefined });

  return context;
};

const { want_to_watch: $$wantToWatch, watched: $$watched } = $$profileLists;

describe("profile removal across navigation", () => {
  const setupRemoval = async () => {
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    storage.set(`${MOCK_STORAGE_KEYS.lists}:movie_fan_42`, JSON.stringify({ want_to_watch: [603], watched: [] }));
    const mock = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
    const deletion = createControlledTransport({ ignoreAbort: true });
    const transport: Transport = (request) =>
      request.method === "DELETE" ? deletion.transport(request) : mock(request);
    const { scope } = await setupSessionScope({ authenticated: true, transport });
    await allSettled(routes.profile.open, { scope, params: undefined });
    const removing = allSettled($$listRemoval.inputs.removePressed, {
      scope,
      params: { list: "want_to_watch", movieId: 603 },
    });
    await deletion.waitForCalls(1);

    return { scope, removing, deletion, mock, storage };
  };

  it("reconciles an early return after the pending DELETE completes", async () => {
    const { scope, removing, deletion, mock } = await setupRemoval();

    scopeBind(routes.home.open, { scope })();
    await vi.waitFor(() => expect(scope.getState($$wantToWatch.outputs.$query)).toBeNull());
    expect(deletion.current().request.signal?.aborted).toBe(false);

    scopeBind(routes.profile.open, { scope })();
    await vi.waitFor(() =>
      expect(scope.getState($$wantToWatch.outputs.$movies).map((movie) => movie.movie_id)).toEqual([603]),
    );
    expect(scope.getState($$listRemoval.outputs.$pending)).toEqual([{ list: "want_to_watch", movieId: 603 }]);
    scopeBind($$listRemoval.inputs.removePressed, { scope })({ list: "want_to_watch", movieId: 603 });
    expect(deletion.calls).toHaveLength(1);

    deletion.current().resolve(await mock(deletion.current().request));
    await removing;

    expect(scope.getState($$wantToWatch.outputs.$movies)).toEqual([]);
    expect(scope.getState($$wantToWatch.outputs.$total)).toBe(0);
    expect(scope.getState($$listRemoval.outputs.$pending)).toEqual([]);
  });

  it.each([204, 401])("ignores an old session's late DELETE response (%s)", async (status) => {
    const { scope, removing, deletion, storage } = await setupRemoval();

    scopeBind($$session.inputs.signedOut, { scope })();
    await vi.waitFor(() => expect(scope.getState(router.$path)).toBe("/"));
    expect(deletion.current().request.signal?.aborted).toBe(true);

    storage.set(MOCK_STORAGE_KEYS.sessionUser, "new_user");
    storage.set(`${MOCK_STORAGE_KEYS.lists}:new_user`, JSON.stringify({ want_to_watch: [603], watched: [] }));
    scopeBind($$session.inputs.sessionCreated, { scope })({
      ...sessionInfo,
      user: { ...sessionInfo.user, username: "new_user" },
    });
    scopeBind(routes.profile.open, { scope })();
    await vi.waitFor(() =>
      expect(scope.getState($$wantToWatch.outputs.$movies).map((movie) => movie.movie_id)).toEqual([603]),
    );

    deletion.current().resolve(
      status === 204
        ? jsonResponse(204, "")
        : jsonResponse(401, {
            code: "SESSION_EXPIRED",
            message: "Сессия истекла",
            field: null,
          }),
    );
    await removing;

    expect(scope.getState($$session.outputs.$user)?.username).toBe("new_user");
    expect(scope.getState($$wantToWatch.outputs.$movies).map((movie) => movie.movie_id)).toEqual([603]);
    expect(scope.getState(router.$path)).toBe("/profile");
  });
});

describe("profile route guard", () => {
  it("redirects guest to login with return path and replaces history entry", async () => {
    const { scope, history } = await setupSessionScope();

    await allSettled(routes.profile.open, { scope, params: undefined });

    expect(scope.getState(router.$path)).toBe("/login");
    expect(scope.getState(router.$query)).toEqual({ redirect: "/profile" });
    expect(scope.getState($$profile.outputs.readyRoute.$isOpened)).toBe(false);
    expect(history.index).toBe(1);

    await allSettled(router.back, { scope });

    expect(scope.getState(router.$path)).toBe("/");
  });

  it("keeps query of protected page in redirect", async () => {
    const { scope } = await setupSessionScope();

    await allSettled(routes.profile.open, { scope, params: { query: { tab: "watched" } } });

    expect(scope.getState(router.$path)).toBe("/login");
    expect(scope.getState(router.$query)).toEqual({ redirect: "/profile?tab=watched" });
  });

  it("opens profile for authenticated user", async () => {
    const { scope } = await setupSessionScope({ authenticated: true });

    await allSettled(routes.profile.open, { scope, params: undefined });

    expect(scope.getState(router.$path)).toBe("/profile");
    expect(scope.getState($$profile.outputs.readyRoute.$isOpened)).toBe(true);
  });

  it("sends user to home after sign out on profile", async () => {
    const { scope } = await setupSessionScope({ authenticated: true });

    await allSettled(routes.profile.open, { scope, params: undefined });
    await allSettled($$session.inputs.signedOut, { scope });

    expect(scope.getState(router.$path)).toBe("/");
    expect(scope.getState($$profile.outputs.readyRoute.$isOpened)).toBe(false);
  });
});

describe("profile tabs", () => {
  it("keeps list requests running across tab changes and cancels them when the profile closes", async () => {
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    const mock = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
    const lists = createControlledTransport({ ignoreAbort: true });
    const transport: Transport = (request) =>
      request.path.startsWith("/users/me/lists/") ? lists.transport(request) : mock(request);
    const { scope } = await setupSessionScope({ authenticated: true, transport });

    const opening = allSettled(routes.profile.open, { scope, params: undefined });
    await lists.waitForCalls(1);
    const switching = allSettled(tabSelected, { scope, params: "security" });
    await vi.waitFor(() => expect(scope.getState(router.$query)).toEqual({ tab: "security" }));
    expect(lists.calls[0].request.signal?.aborted).toBe(false);
    lists.current().resolve(jsonResponse(200, { movies: [], total: 0 }));
    await Promise.all([opening, switching]);
    expect(scope.getState($$wantToWatch.outputs.$status)).toBe("ready");

    await allSettled(tabSelected, { scope, params: "want_to_watch" });
    expect(lists.calls).toHaveLength(1);
    const watching = allSettled(tabSelected, { scope, params: "watched" });
    await lists.waitForCalls(2);
    const closing = allSettled(routes.home.open, { scope, params: undefined });
    await vi.waitFor(() => expect(lists.current().request.signal?.aborted).toBe(true));
    lists.current().resolve(jsonResponse(200, { movies: [], total: 0 }));
    await Promise.all([watching, closing]);
    expect(scope.getState($$wantToWatch.outputs.$query)).toBeNull();
    expect(scope.getState($$watched.outputs.$query)).toBeNull();
    expect(scope.getState($$watched.outputs.$status)).toBe("idle");
  });
  it("stores the selected tab in the address and returns with back", async () => {
    const { scope, history } = await setupProfile();

    expect(scope.getState($$wantToWatch.outputs.$query)?.list).toBe("want_to_watch");

    await allSettled(tabSelected, { scope, params: "watched" });

    expect(scope.getState(router.$query)).toEqual({ tab: "watched" });
    expect(scope.getState($$watched.outputs.$query)?.list).toBe("watched");
    expect(history.index).toBe(2);

    await allSettled(tabSelected, { scope, params: "want_to_watch" });

    expect(scope.getState(router.$query)).toEqual({});
    expect(history.index).toBe(3);

    await allSettled(router.back, { scope });

    expect(scope.getState(router.$query)).toEqual({ tab: "watched" });
    expect(scope.getState($$watched.outputs.$query)?.list).toBe("watched");
  });

  it("does not add a history entry when the selected tab is pressed again", async () => {
    const { scope, history } = await setupProfile();

    await allSettled(tabSelected, { scope, params: "want_to_watch" });

    expect(history.index).toBe(1);
  });

  it("loads the profile once while switching tabs", async () => {
    const { scope } = await setupProfile();

    expect(scope.getState($$userProfile.outputs.$status)).toBe("ready");

    await allSettled(tabSelected, { scope, params: "watched" });

    expect(scope.getState($$userProfile.outputs.$status)).toBe("ready");
  });

  it("resets profile data when leaving the page", async () => {
    const { scope } = await setupProfile();

    await allSettled(routes.home.open, { scope, params: undefined });

    expect(scope.getState($$userProfile.outputs.$status)).toBe("idle");
    expect(scope.getState($$userProfile.outputs.$profile)).toBeNull();
    expect(scope.getState($$wantToWatch.outputs.$status)).toBe("idle");
    expect(scope.getState($$watched.outputs.$status)).toBe("idle");
    expect(scope.getState($$listRemoval.outputs.$pending)).toEqual([]);
  });

  it.each(["ratings", "reviews", "security"] as const)("preserves the list on the %s tab", async (tab) => {
    const { scope } = await setupProfile();

    expect(scope.getState($$wantToWatch.outputs.$status)).toBe("ready");
    await allSettled($$wantToWatch.inputs.sortSelected, { scope, params: "title_asc" });
    await allSettled($$wantToWatch.inputs.draftChanged, { scope, params: "draft" });

    await allSettled(tabSelected, { scope, params: tab });

    expect(scope.getState(router.$query)).toEqual({ tab });
    expect(scope.getState($$wantToWatch.outputs.$status)).toBe("ready");
    expect(scope.getState($$wantToWatch.outputs.$query)?.sort).toBe("title_asc");

    await allSettled(tabSelected, { scope, params: "watched" });

    expect(scope.getState($$watched.outputs.$status)).toBe("ready");
    expect(scope.getState($$watched.outputs.$query)?.sort).toBe("newest");
    expect(scope.getState($$watched.outputs.$draft)).toBe("");
    await allSettled(tabSelected, { scope, params: "want_to_watch" });
    expect(scope.getState($$wantToWatch.outputs.$draft)).toBe("draft");
  });

  it("resets the password form when the user leaves the security tab", async () => {
    const { scope } = await setupProfile();

    await allSettled(tabSelected, { scope, params: "security" });
    await allSettled($$changePassword.inputs.opened, { scope });
    await allSettled($$changePassword.inputs.fieldChanged, {
      scope,
      params: { field: "password", value: "Kino#2027" },
    });

    await allSettled(tabSelected, { scope, params: "reviews" });

    expect(scope.getState($$changePassword.outputs.$isOpen)).toBe(false);
    expect(scope.getState($$changePassword.outputs.$values).password).toBe("");
  });

  it("closes the sign out dialog and the password form when leaving the page", async () => {
    const { scope } = await setupProfile();

    await allSettled(tabSelected, { scope, params: "security" });
    await allSettled($$changePassword.inputs.opened, { scope });
    await allSettled($$signOutDialog.inputs.opened, { scope });

    await allSettled(routes.home.open, { scope, params: undefined });

    expect(scope.getState($$changePassword.outputs.$isOpen)).toBe(false);
    expect(scope.getState($$signOutDialog.outputs.$isOpen)).toBe(false);
  });
});
