import { invoke } from "@withease/factories";
import { allSettled, fork } from "effector";
import { describe, expect, it, vi } from "vitest";

import { createMoviePageFactory } from "@/pages/movie/model/movie";
import { createMovieReviewReactions } from "@/pages/movie/model/review-reactions";

import { $$session } from "@/entities/session";

import { type MovieReview, requestFx, transportFx } from "@/shared/api";
import { REVIEW_FIXTURES } from "@/shared/api/mocks/movies";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { sessionInfo } from "../../session-scope";

const firstReview = { ...REVIEW_FIXTURES[0], likes: 4, dislikes: 2, my_reaction: null };
const secondReview = { ...REVIEW_FIXTURES[1], likes: 8, dislikes: 3, my_reaction: "dislike" as const };
const ownReview = { ...REVIEW_FIXTURES[2], review_id: 501, username: sessionInfo.user.username };

const setup = async ({
  authenticated = true,
  reviews = [firstReview, secondReview] as MovieReview[],
  hasMore = false,
} = {}) => {
  const $$movie = invoke(createMoviePageFactory);
  const $$reactions = invoke(createMovieReviewReactions, $$movie);
  const $$reviews = $$movie.$$reviews;
  const transport = createControlledTransport({ ignoreAbort: true });
  const scope = fork({ handlers: [[transportFx, transport.transport]] });

  if (authenticated) {
    await allSettled($$session.inputs.sessionCreated, { scope, params: sessionInfo });
  } else {
    await allSettled($$session.inputs.sessionInvalidated, { scope });
  }

  const loading = allSettled($$reviews.inputs.opened, { scope, params: "157336" });
  await transport.waitForCalls(1);
  transport.current().resolve(jsonResponse(200, { reviews, own_review: ownReview, has_more: hasMore }));
  await loading;

  return { $$reviews, $$reactions, transport, scope };
};

describe("review reactions", () => {
  it("keeps newer card data when a page response already includes the pending reaction", async () => {
    const { $$reviews, $$reactions, scope, transport } = await setup({ hasMore: true });
    const reacting = allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: firstReview.review_id, reaction: "like" },
    });
    await transport.waitForCalls(2);
    const loading = allSettled($$reviews.inputs.morePressed, { scope });
    await transport.waitForCalls(3);
    const latest = { ...firstReview, likes: 19, title: "Обновлённый заголовок", my_reaction: "like" };
    transport.calls[2].resolve(jsonResponse(200, { reviews: [latest], has_more: false }));
    await vi.waitFor(() => expect(scope.getState($$reviews.outputs.$reviews)[0].likes).toBe(19));
    transport.calls[1].resolve(jsonResponse(204, ""));
    await Promise.all([reacting, loading]);

    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject(latest);
  });

  it("sets, switches and removes a reaction only after server confirmation", async () => {
    const { $$reviews, $$reactions, scope, transport } = await setup();
    const press = (reaction: "like" | "dislike") =>
      allSettled($$reactions.inputs.reactionPressed, { scope, params: { reviewId: firstReview.review_id, reaction } });

    const liking = press("like");
    await transport.waitForCalls(2);
    expect(transport.current().request).toMatchObject({
      method: "PUT",
      path: `/reviews/${firstReview.review_id}/reaction`,
      body: { reaction: "like" },
    });
    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject(firstReview);
    expect(scope.getState($$reactions.outputs.$pending)[firstReview.review_id]).toBe(true);
    transport.current().resolve(jsonResponse(204, ""));
    await liking;
    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject({ likes: 5, dislikes: 2, my_reaction: "like" });

    const switching = press("dislike");
    await transport.waitForCalls(3);
    expect(transport.current().request.body).toEqual({ reaction: "dislike" });
    transport.current().resolve(jsonResponse(204, ""));
    await switching;
    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject({
      likes: 4,
      dislikes: 3,
      my_reaction: "dislike",
    });

    const removing = press("dislike");
    await transport.waitForCalls(4);
    expect(transport.current().request).toMatchObject({
      method: "DELETE",
      path: `/reviews/${firstReview.review_id}/reaction`,
    });
    transport.current().resolve(jsonResponse(204, ""));
    await removing;
    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject(firstReview);
    expect(scope.getState($$reactions.outputs.$pending)[firstReview.review_id]).toBe(false);
  });

  it("locks only the pending review and accepts responses for different reviews in any order", async () => {
    const { $$reviews, $$reactions, scope, transport } = await setup();
    const first = allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: firstReview.review_id, reaction: "like" },
    });
    const duplicate = allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: firstReview.review_id, reaction: "dislike" },
    });
    const second = allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: secondReview.review_id, reaction: "like" },
    });
    await transport.waitForCalls(3);
    expect(transport.calls[1].request.signal?.aborted).toBe(false);
    transport.calls[2].resolve(jsonResponse(204, ""));
    transport.calls[1].resolve(jsonResponse(204, ""));
    await Promise.all([first, duplicate, second]);

    expect(scope.getState($$reviews.outputs.$reviews)).toMatchObject([
      { review_id: firstReview.review_id, likes: 5, dislikes: 2, my_reaction: "like" },
      { review_id: secondReview.review_id, likes: 9, dislikes: 2, my_reaction: "like" },
    ]);
  });

  it("keeps the previous reaction after an error and allows retrying", async () => {
    const { $$reviews, $$reactions, scope, transport } = await setup();
    const intent = { reviewId: secondReview.review_id, reaction: "dislike" as const };
    const removing = allSettled($$reactions.inputs.reactionPressed, { scope, params: intent });
    await transport.waitForCalls(2);
    transport.current().resolve(jsonResponse(503, { code: "INTERNAL_ERROR", message: "error", field: null }));
    await removing;

    expect(scope.getState($$reviews.outputs.$reviews)[1]).toMatchObject(secondReview);
    expect(scope.getState($$reactions.outputs.$pending)[secondReview.review_id]).toBe(false);
    expect(scope.getState($$reactions.outputs.$errors)[secondReview.review_id]).toContain(
      "Не удалось сохранить реакцию",
    );

    const retry = allSettled($$reactions.inputs.reactionPressed, { scope, params: intent });
    await transport.waitForCalls(3);
    expect(scope.getState($$reactions.outputs.$errors)[secondReview.review_id]).toBeNull();
    transport.current().resolve(jsonResponse(204, ""));
    await retry;
    expect(scope.getState($$reviews.outputs.$reviews)[1]).toMatchObject({ likes: 8, dislikes: 2, my_reaction: null });
  });

  it("does not send reactions for own, missing, or no longer displayed reviews", async () => {
    const { $$reviews, $$reactions, scope, transport } = await setup();
    await allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: ownReview.review_id, reaction: "like" },
    });
    await allSettled($$reactions.inputs.reactionPressed, { scope, params: { reviewId: 9999, reaction: "like" } });
    await allSettled($$reviews.inputs.closed, { scope });
    await allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: firstReview.review_id, reaction: "like" },
    });
    expect(transport.calls).toHaveLength(1);
  });

  it("opens login for a guest without writing a reaction", async () => {
    const { $$reactions, scope, transport } = await setup({ authenticated: false });
    await allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: firstReview.review_id, reaction: "like" },
    });
    expect(transport.calls).toHaveLength(1);
    expect(scope.getState($$session.outputs.$isLoginDialogOpened)).toBe(true);
  });

  it.each([204, 401, 503])("ignores a late %s after reopening and keeps a new request pending", async (status) => {
    const { $$reviews, $$reactions, scope, transport } = await setup();
    const intent = { reviewId: firstReview.review_id, reaction: "like" as const };
    const first = allSettled($$reactions.inputs.reactionPressed, { scope, params: intent });
    await transport.waitForCalls(2);
    const closing = allSettled($$reviews.inputs.closed, { scope });
    const reopening = allSettled($$reviews.inputs.opened, { scope, params: "157336" });
    await transport.waitForCalls(3);
    expect(transport.calls[1].request.signal?.aborted).toBe(true);
    transport.calls[2].resolve(jsonResponse(200, { reviews: [firstReview], has_more: false }));
    await vi.waitFor(() => expect(scope.getState($$reviews.outputs.$ownershipLoaded)).toBe(true));
    const second = allSettled($$reactions.inputs.reactionPressed, { scope, params: intent });
    await transport.waitForCalls(4);
    transport.calls[1].resolve(
      jsonResponse(
        status,
        status === 204
          ? ""
          : { code: status === 401 ? "SESSION_REQUIRED" : "INTERNAL_ERROR", message: "old", field: null },
      ),
    );
    await vi.waitFor(() => expect(scope.getState(requestFx.inFlight)).toBe(1));
    expect(scope.getState($$reactions.outputs.$pending)[firstReview.review_id]).toBe(true);
    expect(scope.getState($$reactions.outputs.$errors)[firstReview.review_id]).toBeNull();
    expect(scope.getState($$session.outputs.$status)).toBe("authenticated");
    transport.calls[3].resolve(jsonResponse(204, ""));
    await Promise.all([first, closing, reopening, second]);
    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject({ likes: 5, my_reaction: "like" });
  });

  it("aborts when the viewer changes and ignores the former user's unauthorized response", async () => {
    const { $$reviews, $$reactions, scope, transport } = await setup();
    const reacting = allSettled($$reactions.inputs.reactionPressed, {
      scope,
      params: { reviewId: firstReview.review_id, reaction: "like" },
    });
    await transport.waitForCalls(2);
    const signedIn = allSettled($$session.inputs.sessionCreated, {
      scope,
      params: { ...sessionInfo, user: { ...sessionInfo.user, username: "another_user" } },
    });
    expect(transport.current().request.signal?.aborted).toBe(true);
    transport.current().resolve(jsonResponse(401, { code: "SESSION_REQUIRED", message: "old", field: null }));
    await Promise.all([reacting, signedIn]);

    expect(scope.getState($$session.outputs.$status)).toBe("authenticated");
    expect(scope.getState($$reviews.outputs.$reviews)[0]).toMatchObject(firstReview);
    expect(scope.getState($$reactions.outputs.$pending)).toEqual({});
    expect(scope.getState($$reactions.outputs.$errors)).toEqual({});
  });
});
