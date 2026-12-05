import { invoke } from "@withease/factories";
import { allSettled, fork } from "effector";
import { describe, expect, it } from "vitest";

import { createMovieReviewsFactory } from "@/pages/movie/model/reviews";

import { transportFx } from "@/shared/api";
import { REVIEW_FIXTURES } from "@/shared/api/mocks/movies";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";

const ownReview = { ...REVIEW_FIXTURES[0], review_id: 501, username: "current-user" };

const setup = () => {
  const $$model = invoke(createMovieReviewsFactory);
  const transport = createControlledTransport({ ignoreAbort: true });
  const scope = fork({ handlers: [[transportFx, transport.transport]] });

  return { $$model, transport, scope };
};

const load = async (context: ReturnType<typeof setup>, hasMore = true, withOwn = true) => {
  const { $$model, scope, transport } = context;
  const loading = allSettled($$model.inputs.opened, { scope, params: "157336" });

  await transport.waitForCalls(1);
  transport.current().resolve(
    jsonResponse(200, {
      reviews: REVIEW_FIXTURES.slice(0, 10),
      own_review: withOwn ? ownReview : undefined,
      has_more: hasMore,
    }),
  );
  await loading;
};

describe("movie review pagination", () => {
  it.each([true, false])("includes the owner's review in the initial ten-card limit: %s", async (withOwn) => {
    const context = setup();
    const { $$model, scope } = context;

    await load(context, true, withOwn);

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, withOwn ? 9 : 10));
    expect(scope.getState($$model.outputs.$ownReview)).toEqual(withOwn ? ownReview : null);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(true);
  });

  it("keeps the final buffered review available without fetching another server page", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context, false);

    expect(scope.getState($$model.outputs.$reviews)).toHaveLength(9);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(true);

    await allSettled($$model.inputs.morePressed, { scope });
    await allSettled($$model.inputs.morePressed, { scope });

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, 10));
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    expect(transport.calls).toHaveLength(1);
  });

  it("adds at most ten cards per click without losing the first page's buffered review", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context);

    const more = allSettled($$model.inputs.morePressed, { scope });
    const repeated = allSettled($$model.inputs.morePressed, { scope });
    await transport.waitForCalls(2);
    expect(transport.current().request.path).toBe("/movies/157336/reviews?sort=best&page=2");
    expect(scope.getState($$model.outputs.$reviews)).toHaveLength(9);
    transport.current().resolve(jsonResponse(200, { reviews: REVIEW_FIXTURES.slice(10, 20), has_more: true }));
    await Promise.all([more, repeated]);

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, 19));

    const last = allSettled($$model.inputs.morePressed, { scope });
    await transport.waitForCalls(3);
    expect(transport.current().request.path).toBe("/movies/157336/reviews?sort=best&page=3");
    transport.current().resolve(jsonResponse(200, { reviews: REVIEW_FIXTURES.slice(20), has_more: false }));
    await last;

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    expect(scope.getState($$model.outputs.$ownReview)).toEqual(ownReview);
  });

  it("preserves the visible portion and buffer on failure, then retries the same page once", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context);

    const more = allSettled($$model.inputs.morePressed, { scope });
    await transport.waitForCalls(2);
    transport.current().resolve(jsonResponse(502, "Bad gateway"));
    await more;
    await allSettled($$model.inputs.morePressed, { scope });

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, 9));
    expect(scope.getState($$model.outputs.$error)).toBe(true);
    expect(transport.calls).toHaveLength(2);

    const retry = allSettled($$model.inputs.retryPressed, { scope });
    const repeated = allSettled($$model.inputs.retryPressed, { scope });
    await transport.waitForCalls(3);
    expect(transport.current().request.path).toBe("/movies/157336/reviews?sort=best&page=2");
    transport.current().resolve(jsonResponse(200, { reviews: REVIEW_FIXTURES.slice(10, 20), has_more: false }));
    await Promise.all([retry, repeated]);

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, 19));
    expect(scope.getState($$model.outputs.$error)).toBe(false);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(true);

    await allSettled($$model.inputs.morePressed, { scope });

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, 20));
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    expect(transport.calls).toHaveLength(3);
  });

  it("updates visible and buffered reviews in place without losing reactions to a stale page duplicate", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;
    const updated = { ...REVIEW_FIXTURES[0], likes: 99, my_reaction: "like" as const };
    const buffered = { ...REVIEW_FIXTURES[9], dislikes: 99, my_reaction: "dislike" as const };

    await load(context);

    const more = allSettled($$model.inputs.morePressed, { scope });
    await transport.waitForCalls(2);
    const updating = allSettled($$model.inputs.reviewChanged, { scope, params: updated });
    const updatingBuffered = allSettled($$model.inputs.reviewChanged, { scope, params: buffered });

    expect(scope.getState($$model.outputs.$reviews)).toEqual([updated, ...REVIEW_FIXTURES.slice(1, 9)]);
    transport
      .current()
      .resolve(jsonResponse(200, { reviews: [REVIEW_FIXTURES[0], ...REVIEW_FIXTURES.slice(10, 19)], has_more: false }));
    await Promise.all([more, updating, updatingBuffered]);

    expect(scope.getState($$model.outputs.$reviews)).toEqual([
      updated,
      ...REVIEW_FIXTURES.slice(1, 9),
      buffered,
      ...REVIEW_FIXTURES.slice(10, 19),
    ]);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    expect(transport.calls).toHaveLength(2);
  });

  it("updates the owner's card without restarting pagination", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context, false);

    const updated = { ...ownReview, likes: 25 };
    await allSettled($$model.inputs.reviewChanged, { scope, params: updated });

    expect(scope.getState($$model.outputs.$ownReview)).toEqual(updated);
    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(0, 9));
    expect(scope.getState($$model.outputs.$hasMore)).toBe(true);
    expect(transport.calls).toHaveLength(1);
  });

  it("resets the buffer and reaction updates on sort and ignores the previous page's late response", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context);
    await allSettled($$model.inputs.reviewChanged, {
      scope,
      params: { ...REVIEW_FIXTURES[0], likes: 99 },
    });

    const more = allSettled($$model.inputs.morePressed, { scope });
    await transport.waitForCalls(2);
    const sorting = allSettled($$model.inputs.sortChanged, { scope, params: "worst" });
    await transport.waitForCalls(3);

    expect(transport.calls[1].request.signal?.aborted).toBe(true);
    expect(scope.getState($$model.outputs.$reviews)).toEqual([]);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    expect(transport.current().request.path).toBe("/movies/157336/reviews?sort=worst&page=1");
    transport.calls[2].resolve(
      jsonResponse(200, { reviews: [REVIEW_FIXTURES[0]], own_review: ownReview, has_more: false }),
    );
    transport.calls[1].resolve(jsonResponse(200, { reviews: REVIEW_FIXTURES.slice(10, 20), has_more: true }));
    await Promise.all([more, sorting]);

    expect(scope.getState($$model.outputs.$reviews)).toEqual([REVIEW_FIXTURES[0]]);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    expect(scope.getState($$model.outputs.$ownReview)).toEqual(ownReview);
  });

  it("clears ownership and the buffered tail on refresh", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context, false);

    const refreshing = allSettled($$model.inputs.refreshed, { scope });
    await transport.waitForCalls(2);
    expect(scope.getState($$model.outputs.$reviews)).toEqual([]);
    expect(scope.getState($$model.outputs.$ownReview)).toBeNull();
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
    transport.current().resolve(jsonResponse(200, { reviews: REVIEW_FIXTURES.slice(10, 20), has_more: false }));
    await refreshing;

    expect(scope.getState($$model.outputs.$reviews)).toEqual(REVIEW_FIXTURES.slice(10, 20));
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
  });

  it("clears the buffer on close and ignores a late page failure after reopening", async () => {
    const context = setup();
    const { $$model, scope, transport } = context;

    await load(context);

    const more = allSettled($$model.inputs.morePressed, { scope });
    await transport.waitForCalls(2);
    const closing = allSettled($$model.inputs.closed, { scope });

    expect(transport.calls[1].request.signal?.aborted).toBe(true);
    expect(scope.getState($$model.outputs.$reviews)).toEqual([]);
    expect(scope.getState($$model.outputs.$ownReview)).toBeNull();
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);

    const reopening = allSettled($$model.inputs.opened, { scope, params: "603" });
    await transport.waitForCalls(3);
    expect(transport.current().request.path).toBe("/movies/603/reviews?sort=best&page=1");
    transport.calls[2].resolve(jsonResponse(200, { reviews: [REVIEW_FIXTURES[22]], has_more: false }));
    transport.calls[1].resolve(jsonResponse(502, "Bad gateway"));
    await Promise.all([more, closing, reopening]);

    expect(scope.getState($$model.outputs.$reviews)).toEqual([REVIEW_FIXTURES[22]]);
    expect(scope.getState($$model.outputs.$error)).toBe(false);
    expect(scope.getState($$model.outputs.$hasMore)).toBe(false);
  });
});
