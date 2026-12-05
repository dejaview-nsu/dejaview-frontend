import { allSettled, fork } from "effector";
import { describe, expect, it, vi } from "vitest";

import "@/pages";

import { $$session } from "@/entities/session";

import { transportFx, type TransportRequest } from "@/shared/api";
import { appStarted } from "@/shared/config/init";
import { router } from "@/shared/routes";

import { jsonResponse } from "../../controlled-transport";
import { sessionInfo } from "../../session-scope";

const startAt = async (url: string, authenticated = false) => {
  window.history.replaceState(null, "", url);

  const getSession = vi.fn(async (request: TransportRequest) => {
    if (request.path !== "/auth/session") throw new Error(`Unexpected request: ${request.path}`);

    await new Promise((resolve) => setTimeout(resolve, 20));

    if (authenticated) return jsonResponse(200, sessionInfo);

    return jsonResponse(401, { code: "SESSION_REQUIRED", message: "Войдите", field: null });
  });

  const scope = fork({ handlers: [[transportFx, getSession]] });

  await allSettled(appStarted, { scope });

  return { scope, getSession };
};

describe("app start", () => {
  it.each([false, true])(
    "resolves the home session with all page models loaded (authenticated: %s)",
    async (authenticated) => {
      const { scope, getSession } = await startAt("/", authenticated);

      expect(getSession).toHaveBeenCalledTimes(1);
      expect(scope.getState($$session.outputs.$status)).toBe(authenticated ? "authenticated" : "guest");
      expect(scope.getState(router.$path)).toBe("/");
    },
  );

  it("requests session once when started on /profile", async () => {
    const { scope, getSession } = await startAt("/profile");

    expect(getSession).toHaveBeenCalledTimes(1);
    expect(scope.getState($$session.outputs.$status)).toBe("guest");
    expect(scope.getState(router.$path)).toBe("/login");
    expect(scope.getState(router.$query)).toEqual({ redirect: "/profile" });
  });

  it("requests session once when started on /login", async () => {
    const { scope, getSession } = await startAt("/login");

    expect(getSession).toHaveBeenCalledTimes(1);
    expect(scope.getState($$session.outputs.$status)).toBe("guest");
    expect(scope.getState(router.$path)).toBe("/login");
  });
});
