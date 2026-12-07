import { RouterProvider } from "@effector/router-react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled, type Scope, scopeBind } from "effector";
import { Provider } from "effector-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Routing } from "@/pages";
import { $$deleteProfile, $$userProfile } from "@/pages/profile/model";

import { $$session } from "@/entities/session";

import { type Transport } from "@/shared/api";
import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { router, routes } from "@/shared/routes";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { createTestMockStorage, setupApiScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

const renderApp = (scope: Scope) =>
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Routing />
      </RouterProvider>
    </Provider>,
  );

const setup = async ({ controlled = false, initialEntry = "/profile" } = {}) => {
  const storage = createTestMockStorage();
  storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
  const mock = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const deletion = createControlledTransport({ ignoreAbort: true });
  const transport = vi.fn<Transport>((request) =>
    controlled && request.method === "DELETE" && request.path === "/users/me"
      ? deletion.transport(request)
      : mock(request),
  );
  const { scope } = await act(() => setupApiScope({ initialEntry, transport }));
  renderApp(scope);
  const user = userEventSetup();

  await user.click(await screen.findByRole("button", { name: "Удалить профиль" }));

  return { scope, user, storage, transport, deletion };
};

const dialog = () => within(screen.getByRole("alertdialog", { name: "Удаление профиля" }));

afterEach(() => sessionStorage.clear());

describe("profile deletion", () => {
  it.each(["Нет", "Закрыть окно удаления профиля", "Escape"])(
    "%s cancels without sending DELETE or changing the session",
    async (cancel) => {
      const { scope, user, transport } = await setup();

      expect(dialog().getByText("Это действие необратимо. Восстановить профиль не получится.")).toBeVisible();
      expect(dialog().getByText(/отзывы и оценки останутся/)).toBeVisible();

      if (cancel === "Escape") await user.keyboard("{Escape}");
      else await user.click(dialog().getByRole("button", { name: cancel }));

      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(transport.mock.calls.some(([request]) => request.method === "DELETE")).toBe(false);
      expect(scope.getState($$session.outputs.$status)).toBe("authenticated");
      expect(scope.getState(router.$path)).toBe("/profile");
    },
  );

  it("deletes only after confirmation, clears profile and opens home as a guest", async () => {
    const { scope, user, transport } = await setup({ initialEntry: "/profile?tab=reviews" });

    await user.click(dialog().getByRole("button", { name: "Да" }));

    await waitFor(() => expect(scope.getState(router.$path)).toBe("/"));
    expect(scope.getState(router.$query)).toEqual({});
    expect(scope.getState($$session.outputs.$status)).toBe("guest");
    expect(scope.getState($$session.outputs.$user)).toBeNull();
    expect(scope.getState($$userProfile.outputs.$profile)).toBeNull();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(transport.mock.calls.filter(([request]) => request.method === "DELETE")).toHaveLength(1);
    expect(transport.mock.calls.find(([request]) => request.method === "DELETE")?.[0]).toMatchObject({
      path: "/users/me",
      body: undefined,
    });
    expect(transport.mock.calls.some(([request]) => request.path === "/auth/logout")).toBe(false);
  });

  it("locks confirmation, cancel and Escape while pending, then permits retry after an error", async () => {
    const { scope, user, deletion } = await setup({ controlled: true });

    await user.click(dialog().getByRole("button", { name: "Да" }));
    await deletion.waitForCalls(1);
    expect(dialog().getByRole("button", { name: "Да" })).toBeDisabled();
    expect(dialog().getByRole("button", { name: "Нет" })).toBeDisabled();
    expect(dialog().getByRole("button", { name: "Закрыть окно удаления профиля" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeVisible();

    await act(async () => {
      deletion.current().resolve(jsonResponse(500, { code: "INTERNAL_ERROR" }));
      await allSettled(scope);
    });
    expect(dialog().getByRole("alert")).toHaveTextContent("Произошла ошибка. Попробуйте позже");
    expect(scope.getState($$session.outputs.$status)).toBe("authenticated");

    await user.click(dialog().getByRole("button", { name: "Да" }));
    await deletion.waitForCalls(2);
    await act(async () => {
      deletion.current().resolve(jsonResponse(204, ""));
      await allSettled(scope);
    });
    expect(scope.getState(router.$path)).toBe("/");
  });

  it("requires login for a current 401 without treating it as successful deletion", async () => {
    const { scope, user, deletion } = await setup({ controlled: true });

    await user.click(dialog().getByRole("button", { name: "Да" }));
    await deletion.waitForCalls(1);
    await act(async () => {
      deletion.current().resolve(jsonResponse(401, { code: "SESSION_EXPIRED" }));
      await allSettled(scope);
    });

    expect(scope.getState(router.$path)).toBe("/login");
    expect(scope.getState($$session.outputs.$status)).toBe("guest");
    expect(scope.getState($$deleteProfile.outputs.$isOpen)).toBe(false);
  });

  it.each([204, 401, 500])("ignores a late %s after navigation away", async (status) => {
    const { scope, user, deletion } = await setup({ controlled: true });

    await user.click(dialog().getByRole("button", { name: "Да" }));
    await deletion.waitForCalls(1);
    await act(async () => {
      scopeBind(routes.about.open, { scope })({});
      await vi.waitFor(() => expect(deletion.current().request.signal?.aborted).toBe(true));
    });

    await act(async () => {
      deletion.current().resolve(jsonResponse(status, status === 204 ? "" : { code: "SESSION_EXPIRED" }));
      await allSettled(scope);
    });

    expect(scope.getState(router.$path)).toBe("/about");
    expect(scope.getState($$session.outputs.$status)).toBe("authenticated");
    expect(scope.getState($$deleteProfile.outputs.$isOpen)).toBe(false);
  });
});
