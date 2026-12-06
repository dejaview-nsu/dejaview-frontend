import { allSettled, scopeBind } from "effector";
import { afterEach, describe, expect, it, vi } from "vitest";

import { $$oidcCallback } from "@/pages/oidc-callback";

import { $$session } from "@/entities/session";

import { router } from "@/shared/routes";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { sessionInfo, setupApiScope } from "../../session-scope";

const $$link = $$oidcCallback.outputs.$$link;
const linkPath = "/auth/oidc";
const linkQuery = { provider: "google", result: "link_required" };
const invalidCredentials = () =>
  jsonResponse(400, { code: "AUTH_INVALID_CREDENTIALS", message: "Неверный пароль", field: null });

const setup = async () => {
  const transport = createControlledTransport({ ignoreAbort: true });
  let email = "first@example.test";
  let ready = false;
  const { scope } = await setupApiScope({
    initialEntry: `${linkPath}?provider=google&result=link_required`,
    transport: async (request) => {
      if (request.path === "/auth/oidc/pending") {
        return jsonResponse(200, { kind: "link", provider: "google", email, suggested_username: null });
      }

      if (request.path === "/auth/session" && !ready) {
        return jsonResponse(401, { code: "SESSION_REQUIRED", message: "Войдите", field: null });
      }

      return transport.transport(request);
    },
  });
  ready = true;

  const navigate = scopeBind(router.navigate, { scope });
  const changePassword = scopeBind($$link.inputs.passwordChanged, { scope });
  const submit = scopeBind($$link.inputs.submitted, { scope });
  const signIn = () => {
    changePassword("password");
    submit();
  };
  const leave = async () => {
    navigate({ path: "/forgot-password", query: {} });
    await vi.waitFor(() => expect(scope.getState(router.$path)).toBe("/forgot-password"));
  };
  const reopen = async () => {
    email = "second@example.test";
    navigate({ path: linkPath, query: linkQuery });
    await vi.waitFor(() => expect(scope.getState($$link.outputs.$email)).toBe(email));
  };

  return { scope, transport, signIn, leave, reopen };
};

afterEach(() => {
  sessionStorage.clear();
});

describe("OIDC link cancellation", () => {
  it.each(["inactive", "visible"])(
    "does not cancel an unrelated login when the %s link form is reset",
    async (state) => {
      const { scope, transport, leave } = await setup();
      if (state === "inactive") await leave();

      scopeBind($$session.inputs.signedIn, { scope })({ login: "another@example.test", password: "password" });
      await transport.waitForCalls(1);
      const login = transport.current();

      scopeBind(router.navigate, { scope })({ path: "/about", query: {} });
      await vi.waitFor(() => expect(scope.getState(router.$path)).toBe("/about"));

      expect.soft(login.request.signal?.aborted).toBe(false);
      expect.soft(scope.getState($$session.outputs.$isSigningIn)).toBe(true);
      login.resolve(invalidCredentials());
      await allSettled(scope);

      expect(scope.getState($$session.outputs.$loginError)?.code).toBe("AUTH_INVALID_CREDENTIALS");
      expect(scope.getState($$session.outputs.$isSigningIn)).toBe(false);
    },
  );

  it("does not cancel an unrelated login after its own attempt has failed", async () => {
    const { scope, transport, signIn, leave } = await setup();
    signIn();
    await transport.waitForCalls(1);
    transport.current().resolve(invalidCredentials());
    await allSettled(scope);

    scopeBind($$session.inputs.signedIn, { scope })({ login: "another@example.test", password: "password" });
    await transport.waitForCalls(2);
    const login = transport.current();

    await leave();
    expect.soft(login.request.signal?.aborted).toBe(false);
    login.resolve(invalidCredentials());
    await allSettled(scope);

    expect(scope.getState($$session.outputs.$loginError)?.code).toBe("AUTH_INVALID_CREDENTIALS");
  });

  it("aborts a login on leave and ignores its late CAPTCHA error after reopening for another email", async () => {
    const { scope, transport, signIn, leave, reopen } = await setup();
    signIn();
    await transport.waitForCalls(1);
    const previous = transport.current();

    await leave();
    expect.soft(previous.request.signal?.aborted).toBe(true);
    await reopen();
    previous.resolve(
      jsonResponse(403, {
        code: "AUTH_CAPTCHA_REQUIRED",
        message: "Пройдите проверку",
        field: "captcha_token",
        captcha_required: true,
      }),
    );
    await allSettled(scope);

    expect(scope.getState($$link.outputs.$email)).toBe("second@example.test");
    expect(scope.getState($$link.outputs.$$captcha.outputs.$required)).toBe(false);
    expect(scope.getState($$link.outputs.$serverMessages)).toEqual([]);
    expect(scope.getState($$session.outputs.$isSigningIn)).toBe(false);
  });

  it("starts another login before the cancelled response arrives and ignores the earlier success", async () => {
    const { scope, transport, signIn, leave, reopen } = await setup();
    signIn();
    await transport.waitForCalls(1);
    const previous = transport.current();
    await leave();
    await reopen();
    signIn();

    try {
      await transport.waitForCalls(2);
      expect(transport.current().request).toMatchObject({
        method: "POST",
        path: "/auth/login",
        body: { login: "second@example.test", password: "password" },
      });
      previous.resolve(jsonResponse(200, sessionInfo));
      transport.current().resolve(invalidCredentials());
      await allSettled(scope);

      expect(transport.calls).toHaveLength(2);
      expect(scope.getState(router.$path)).toBe(linkPath);
      expect(scope.getState($$session.outputs.$status)).toBe("guest");
      expect(scope.getState($$session.outputs.$user)).toBeNull();
      expect(scope.getState($$link.outputs.$$captcha.outputs.$required)).toBe(false);
      expect(scope.getState($$session.outputs.$isSigningIn)).toBe(false);
    } finally {
      for (const call of transport.calls) call.resolve(invalidCredentials());
      await allSettled(scope);
    }
  });

  it("aborts the session check after login when leaving and ignores its late authenticated result", async () => {
    const { scope, transport, signIn, leave } = await setup();
    signIn();
    await transport.waitForCalls(1);
    transport.current().resolve(jsonResponse(200, sessionInfo));
    await transport.waitForCalls(2);
    const check = transport.current();
    expect(check.request.path).toBe("/auth/session");

    await leave();
    expect.soft(check.request.signal?.aborted).toBe(true);
    check.resolve(jsonResponse(200, sessionInfo));
    await allSettled(scope);

    expect(scope.getState(router.$path)).toBe("/forgot-password");
    expect(scope.getState($$session.outputs.$status)).toBe("guest");
    expect(scope.getState($$session.outputs.$user)).toBeNull();
    expect(scope.getState($$session.outputs.$isSigningIn)).toBe(false);
  });
});
