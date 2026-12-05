import { invoke } from "@withease/factories";
import { allSettled, createEffect, fork, sample, scopeBind } from "effector";
import { describe, expect, it, vi } from "vitest";

import { createReviewEditor } from "@/features/review-editor";

import { type MovieReview, sessionRequired, transportFx } from "@/shared/api";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";

const review: MovieReview = {
  review_id: 7,
  username: "test",
  title: null,
  body: "🎬".repeat(300),
  verdict: "neutral",
  created_at: "2026-01-02T03:04:00Z",
  is_edited: false,
  likes: 0,
  dislikes: 0,
};

const setup = () => {
  const $$editor = invoke(createReviewEditor);
  const transport = createControlledTransport({ ignoreAbort: true });
  const saved = vi.fn();
  const deleted = vi.fn();
  const invalidated = vi.fn();

  sample({ clock: $$editor.outputs.saved, target: createEffect(saved) });
  sample({ clock: $$editor.outputs.deleted, target: createEffect(deleted) });
  sample({ clock: $$editor.outputs.invalidated, target: createEffect(invalidated) });

  const scope = fork({ handlers: [[transportFx, transport.transport]] });
  const inputs = $$editor.inputs;
  const create = scopeBind(inputs.createOpened, { scope });
  const edit = scopeBind(inputs.editOpened, { scope });
  const remove = scopeBind(inputs.deleteOpened, { scope });
  const submit = scopeBind(inputs.submitted, { scope });
  const confirm = scopeBind(inputs.confirmed, { scope });
  const dismiss = scopeBind(inputs.confirmationDismissed, { scope });
  const deactivate = scopeBind(inputs.deactivated, { scope });
  const change = scopeBind(inputs.textChanged, { scope });
  const verdict = scopeBind(inputs.verdictChanged, { scope });
  const blur = scopeBind(inputs.blurred, { scope });

  return {
    scope,
    outputs: $$editor.outputs,
    transport,
    saved,
    deleted,
    invalidated,
    create,
    edit,
    remove,
    submit,
    confirm,
    dismiss,
    deactivate,
    change,
    verdict,
    blur,
  };
};

describe("review editor", () => {
  it("uses code-point limits, optional title and an explicitly selected verdict", () => {
    const { scope, outputs, create, change, verdict, blur, submit, transport } = setup();
    create(4);
    change({ field: "body", value: "🎬".repeat(299) });
    blur("body");
    blur("verdict");
    submit();
    expect(scope.getState(outputs.$canSubmit)).toBe(false);
    expect(scope.getState(outputs.$errors)).toMatchObject({ body: expect.any(String), verdict: expect.any(String) });
    expect(transport.calls).toHaveLength(0);

    change({ field: "body", value: "🎬".repeat(300) });
    verdict("neutral");
    expect(scope.getState(outputs.$canSubmit)).toBe(true);
    change({ field: "title", value: "🎬".repeat(151) });
    expect(scope.getState(outputs.$draft).title).toBe("🎬".repeat(150));
    change({ field: "title", value: "abc" + "🎬".repeat(150), caret: 3 });
    expect(scope.getState(outputs.$draft).title).toBe("🎬".repeat(150));
    change({ field: "body", value: "🎬".repeat(10001) });
    expect(scope.getState(outputs.$draft).body).toBe("🎬".repeat(10000));
    change({ field: "title", value: "\u0000" });
    expect(scope.getState(outputs.$canSubmit)).toBe(false);
  });

  it("coalesces repeated publish, retries after network failure and closes on success", async () => {
    const { scope, outputs, create, change, verdict, submit, transport, saved } = setup();
    create(4);
    change({ field: "body", value: review.body });
    verdict("neutral");
    submit();
    submit();
    await transport.waitForCalls(1);
    expect(transport.current().request).toMatchObject({
      method: "POST",
      path: "/movies/4/reviews",
      body: { body: review.body, title: null, verdict: "neutral" },
    });
    transport.current().resolve(jsonResponse(503, "unavailable"));
    await allSettled(scope);
    expect(scope.getState(outputs.$error)).toBeTruthy();
    expect(scope.getState(outputs.$canSubmit)).toBe(true);

    submit();
    await transport.waitForCalls(2);
    transport.current().resolve(jsonResponse(201, review));
    await allSettled(scope);
    expect(saved).toHaveBeenCalledWith({ movieId: 4, review });
    expect(scope.getState(outputs.$mode)).toBe(null);
  });

  it("prefills, keeps unsaved changes on No and sends PATCH only after Yes", async () => {
    const { scope, outputs, edit, change, submit, confirm, dismiss, transport, saved } = setup();
    edit({ movieId: 4, review });
    expect(scope.getState(outputs.$draft)).toEqual({ title: "", body: review.body, verdict: review.verdict });
    expect(scope.getState(outputs.$canSubmit)).toBe(false);
    change({ field: "title", value: "Новый заголовок" });
    confirm();
    submit();
    dismiss();
    expect(scope.getState(outputs.$confirmation)).toBe(null);
    expect(scope.getState(outputs.$draft).title).toBe("Новый заголовок");
    expect(transport.calls).toHaveLength(0);

    submit();
    confirm();
    confirm();
    await transport.waitForCalls(1);
    expect(transport.current().request).toMatchObject({
      method: "PATCH",
      path: "/reviews/7",
      body: { title: "Новый заголовок" },
    });
    expect(transport.current().request.body).toEqual({ title: "Новый заголовок" });
    const edited = { ...review, is_edited: true, title: "Новый заголовок" };
    transport.current().resolve(jsonResponse(200, edited));
    await allSettled(scope);
    expect(saved).toHaveBeenCalledWith({ movieId: 4, review: edited });
  });

  it("allows cancellation of deletion and resets a confirmed deletion after success", async () => {
    const { scope, outputs, remove, confirm, dismiss, transport, deleted } = setup();
    remove({ movieId: 4, review });
    expect(scope.getState(outputs.$confirmation)).toBe("delete");
    dismiss();
    expect(scope.getState(outputs.$mode)).toBe(null);
    expect(transport.calls).toHaveLength(0);

    remove({ movieId: 4, review });
    confirm();
    await transport.waitForCalls(1);
    expect(transport.current().request).toMatchObject({ method: "DELETE", path: "/reviews/7" });
    transport.current().resolve(jsonResponse(204, ""));
    await allSettled(scope);
    expect(deleted).toHaveBeenCalledWith({ movieId: 4, reviewId: 7 });
    expect(scope.getState(outputs.$mode)).toBe(null);
  });

  it("aborts pending writes on deactivate and ignores late completion after reopening the same review", async () => {
    const { scope, outputs, edit, change, confirm, submit, deactivate, transport, saved } = setup();
    const item = { movieId: 4, review };
    edit(item);
    change({ field: "title", value: "Изменения" });
    submit();
    confirm();
    await transport.waitForCalls(1);
    deactivate();
    expect(transport.current().request.signal?.aborted).toBe(true);

    edit(item);
    transport.current().resolve(jsonResponse(200, review));
    await allSettled(scope);
    expect(saved).not.toHaveBeenCalled();
    expect(scope.getState(outputs.$mode)).toBe("edit");
    expect(scope.getState(outputs.$pending)).toBe(false);
  });

  it("ignores an expired-session response from an aborted write but handles it for a live write", async () => {
    const { scope, remove, confirm, deactivate, transport } = setup();
    const requireSession = vi.fn();
    sample({ clock: sessionRequired, target: createEffect(requireSession) });

    const item = { movieId: 4, review };
    const expired = jsonResponse(401, { code: "SESSION_EXPIRED", message: "Сессия истекла", field: null });
    remove(item);
    confirm();
    await transport.waitForCalls(1);
    deactivate();
    remove(item);
    transport.calls[0].resolve(expired);
    await allSettled(scope);
    expect(requireSession).not.toHaveBeenCalled();

    confirm();
    await transport.waitForCalls(2);
    transport.calls[1].resolve(expired);
    await allSettled(scope);
    expect(requireSession).toHaveBeenCalledOnce();
  });

  it("requests a refresh when another session has already published a review", async () => {
    const { create, change, verdict, submit, transport, scope, invalidated } = setup();
    create(4);
    change({ field: "body", value: review.body });
    verdict("positive");
    submit();
    await transport.waitForCalls(1);
    transport
      .current()
      .resolve(jsonResponse(409, { code: "REVIEW_ALREADY_EXISTS", field: null, message: "У вас уже есть отзыв" }));
    await allSettled(scope);
    expect(invalidated).toHaveBeenCalledWith({ movieId: 4 });
  });
});
