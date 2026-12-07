import { invoke } from "@withease/factories";
import { allSettled, createEffect, createEvent, createStore, fork, sample, scopeBind } from "effector";
import { describe, expect, it, vi } from "vitest";

import { createDeleteProfileFactory } from "@/features/delete-profile";

import { requestFx, sessionRequired, transportFx } from "@/shared/api";
import { TransportError } from "@/shared/api/transport/errors";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";

const GENERAL = "Произошла ошибка. Попробуйте позже";

const setup = ({ authenticated = true, ignoreAbort = false } = {}) => {
  const sessionChanged = createEvent();
  const authenticatedChanged = createEvent<boolean>();
  const $authenticated = createStore(authenticated);

  sample({ clock: authenticatedChanged, target: $authenticated });

  const $$model = invoke(createDeleteProfileFactory, { $authenticated, sessionChanged });
  const transport = createControlledTransport({ ignoreAbort });
  const deleted = vi.fn();
  const unauthorized = vi.fn();
  const requireSession = vi.fn();

  sample({ clock: $$model.outputs.deleted, target: createEffect(deleted) });

  sample({ clock: $$model.outputs.unauthorized, target: createEffect(unauthorized) });

  sample({ clock: sessionRequired, target: createEffect(requireSession) });

  const scope = fork({ handlers: [[transportFx, transport.transport]] });

  return {
    scope,
    outputs: $$model.outputs,
    transport,
    deleted,
    unauthorized,
    requireSession,
    open: scopeBind($$model.inputs.opened, { scope }),
    dismiss: scopeBind($$model.inputs.dismissed, { scope }),
    close: scopeBind($$model.inputs.closed, { scope }),
    confirm: scopeBind($$model.inputs.confirmed, { scope }),
    changeSession: scopeBind(sessionChanged, { scope }),
    changeAuthenticated: scopeBind(authenticatedChanged, { scope }),
  };
};

const failure = (status: number, code: string) => jsonResponse(status, { code, message: "Ошибка", field: null });

describe("delete profile model", () => {
  it("requires authentication and an open confirmation dialog", async () => {
    const { scope, outputs, open, confirm, changeAuthenticated, transport } = setup({ authenticated: false });

    open();
    confirm();
    await allSettled(scope);

    expect(scope.getState(outputs.$isOpen)).toBe(false);
    expect(transport.calls).toHaveLength(0);

    changeAuthenticated(true);
    confirm();
    await allSettled(scope);

    expect(transport.calls).toHaveLength(0);

    open();
    changeAuthenticated(false);
    confirm();
    await allSettled(scope);

    expect(transport.calls).toHaveLength(0);
  });

  it("dismisses before confirmation without sending a request", async () => {
    const { scope, outputs, open, dismiss, confirm, transport } = setup();

    open();
    expect(scope.getState(outputs.$isOpen)).toBe(true);

    dismiss();
    confirm();
    await allSettled(scope);

    expect(scope.getState(outputs.$isOpen)).toBe(false);
    expect(transport.calls).toHaveLength(0);
  });

  it("sends DELETE without a body and emits deletion only after success", async () => {
    const { scope, outputs, open, confirm, transport, deleted, unauthorized } = setup();

    open();
    confirm();
    await transport.waitForCalls(1);

    expect(transport.current().request).toMatchObject({ method: "DELETE", path: "/users/me", body: undefined });
    expect(scope.getState(outputs.$pending)).toBe(true);
    expect(deleted).not.toHaveBeenCalled();

    transport.current().resolve(jsonResponse(204, ""));
    await allSettled(scope);

    expect(deleted).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(unauthorized).not.toHaveBeenCalled();
    expect(scope.getState(outputs.$pending)).toBe(false);
    expect(scope.getState(outputs.$isOpen)).toBe(false);
    expect(scope.getState(outputs.$error)).toBeNull();
  });

  it("ignores repeated confirmation, dismissal and opening while deleting", async () => {
    const { scope, outputs, open, dismiss, confirm, transport, deleted } = setup();

    open();
    confirm();
    confirm();
    await transport.waitForCalls(1);

    dismiss();
    open();
    confirm();

    expect(scope.getState(outputs.$isOpen)).toBe(true);
    expect(scope.getState(outputs.$pending)).toBe(true);
    expect(transport.current().request.signal?.aborted).toBe(false);
    expect(transport.calls).toHaveLength(1);

    transport.current().resolve(jsonResponse(204, ""));
    await allSettled(scope);

    expect(deleted).toHaveBeenCalledOnce();
  });

  it.each([
    [429, "RATE_LIMITED"],
    [500, "INTERNAL_ERROR"],
    [503, "SERVICE_UNAVAILABLE"],
  ])("shows a generic error after HTTP %s and permits retry", async (status, code) => {
    const { scope, outputs, open, confirm, transport, deleted } = setup();

    open();
    confirm();
    await transport.waitForCalls(1);
    transport.current().resolve(failure(status, code));
    await allSettled(scope);

    expect(scope.getState(outputs.$error)).toBe(GENERAL);
    expect(scope.getState(outputs.$isOpen)).toBe(true);
    expect(scope.getState(outputs.$pending)).toBe(false);
    expect(deleted).not.toHaveBeenCalled();

    confirm();
    await transport.waitForCalls(2);

    expect(scope.getState(outputs.$error)).toBeNull();

    transport.current().resolve(jsonResponse(204, ""));
    await allSettled(scope);

    expect(deleted).toHaveBeenCalledOnce();
  });

  it.each(["network", "timeout"] as const)("keeps the dialog open after %s failure", async (kind) => {
    const { scope, outputs, open, confirm, transport, deleted } = setup();

    open();
    confirm();
    await transport.waitForCalls(1);
    transport.current().reject(new TransportError(kind));
    await allSettled(scope);

    expect(scope.getState(outputs.$error)).toBe(GENERAL);
    expect(scope.getState(outputs.$isOpen)).toBe(true);
    expect(scope.getState(outputs.$pending)).toBe(false);
    expect(deleted).not.toHaveBeenCalled();
  });

  it("clears the previous error when the dialog is dismissed and opened again", async () => {
    const { scope, outputs, open, dismiss, confirm, transport } = setup();

    open();
    confirm();
    await transport.waitForCalls(1);
    transport.current().resolve(failure(500, "INTERNAL_ERROR"));
    await allSettled(scope);

    dismiss();
    open();

    expect(scope.getState(outputs.$error)).toBeNull();
    expect(scope.getState(outputs.$isOpen)).toBe(true);
  });

  it.each(["SESSION_REQUIRED", "SESSION_EXPIRED"])("reports a live %s without claiming deletion", async (code) => {
    const { scope, outputs, open, confirm, transport, deleted, unauthorized, requireSession } = setup();

    open();
    confirm();
    await transport.waitForCalls(1);
    transport.current().resolve(failure(401, code));
    await allSettled(scope);

    expect(unauthorized).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 401, code }));
    expect(deleted).not.toHaveBeenCalled();
    expect(requireSession).not.toHaveBeenCalled();
    expect(scope.getState(outputs.$error)).toBeNull();
    expect(scope.getState(outputs.$isOpen)).toBe(false);
    expect(scope.getState(outputs.$pending)).toBe(false);
  });

  it.each(["close", "session"])("aborts a pending request on %s and permits another deletion", async (reason) => {
    const { scope, outputs, open, close, changeSession, confirm, transport, deleted } = setup();

    open();
    confirm();
    await transport.waitForCalls(1);
    const first = transport.current();

    if (reason === "close") close();
    else changeSession();

    await allSettled(scope);

    expect(first.request.signal?.aborted).toBe(true);
    expect(scope.getState(outputs.$pending)).toBe(false);
    expect(scope.getState(outputs.$isOpen)).toBe(false);
    expect(deleted).not.toHaveBeenCalled();

    open();
    confirm();
    await transport.waitForCalls(2);
    transport.current().resolve(jsonResponse(204, ""));
    await allSettled(scope);

    expect(deleted).toHaveBeenCalledOnce();
  });

  it.each([
    ["success", 204, ""],
    ["server failure", 500, "INTERNAL_ERROR"],
    ["expired session", 401, "SESSION_EXPIRED"],
  ])("ignores late %s after closing and reopening", async (_, status, code) => {
    const { scope, outputs, open, close, confirm, transport, deleted, unauthorized, requireSession } = setup({
      ignoreAbort: true,
    });

    open();
    confirm();
    await transport.waitForCalls(1);
    const late = transport.current();

    close();
    open();
    late.resolve(status === 204 ? jsonResponse(204, "") : failure(status, code));
    await allSettled(scope);

    expect(scope.getState(outputs.$isOpen)).toBe(true);
    expect(scope.getState(outputs.$pending)).toBe(false);
    expect(scope.getState(outputs.$error)).toBeNull();
    expect(deleted).not.toHaveBeenCalled();
    expect(unauthorized).not.toHaveBeenCalled();
    expect(requireSession).not.toHaveBeenCalled();
  });

  it("restarts before an aborted request settles and protects the new pending state", async () => {
    const { scope, outputs, open, changeSession, confirm, transport, deleted, unauthorized, requireSession } = setup({
      ignoreAbort: true,
    });

    open();
    confirm();
    await transport.waitForCalls(1);
    const late = transport.current();

    changeSession();
    open();
    confirm();
    await transport.waitForCalls(2);

    expect(late.request.signal?.aborted).toBe(true);
    late.resolve(failure(401, "SESSION_EXPIRED"));
    await vi.waitFor(() => expect(scope.getState(requestFx.inFlight)).toBe(1));

    expect(scope.getState(outputs.$isOpen)).toBe(true);
    expect(scope.getState(outputs.$pending)).toBe(true);
    expect(scope.getState(outputs.$error)).toBeNull();
    expect(deleted).not.toHaveBeenCalled();
    expect(unauthorized).not.toHaveBeenCalled();
    expect(requireSession).not.toHaveBeenCalled();

    transport.current().resolve(jsonResponse(204, ""));
    await allSettled(scope);

    expect(deleted).toHaveBeenCalledOnce();
    expect(scope.getState(outputs.$pending)).toBe(false);
    expect(scope.getState(outputs.$isOpen)).toBe(false);
  });
});
