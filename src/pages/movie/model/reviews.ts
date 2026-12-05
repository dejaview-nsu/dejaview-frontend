import { concurrency, createMutation } from "@farfetched/core";
import { createFactory } from "@withease/factories";
import { combine, createEvent, createStore, sample } from "effector";
import { readonly } from "patronum";

import { type MovieReview } from "@/shared/api";

import { getReviews, type ReviewSort } from "../api/request";

type ReviewRequest = { movieId: string; sort: ReviewSort; page: number; revision: number };

const PAGE_SIZE = 10;

export const createMovieReviewsFactory = createFactory(() => {
  const opened = createEvent<string>();
  const closed = createEvent();
  const sortChanged = createEvent<ReviewSort>();
  const morePressed = createEvent();
  const retryPressed = createEvent();
  const refreshed = createEvent();
  const ownChanged = createEvent<MovieReview | null>();
  const reviewChanged = createEvent<MovieReview>();
  const restarted = createEvent<{ movieId: string; sort: ReviewSort }>();
  const requested = createEvent<ReviewRequest>();

  const reviewsMutation = createMutation({
    name: "movieReviews",
    handler: (request: ReviewRequest) => getReviews(request),
  });

  concurrency(reviewsMutation, { strategy: "TAKE_LATEST", abortAll: closed });

  const $request = createStore<ReviewRequest | null>(null);
  const $revision = createStore(0);
  const $loadedReviews = createStore<MovieReview[]>([]);
  const $updatedReviews = createStore<Record<number, MovieReview>>({});
  const $visibleCount = createStore(0);
  const $ownReview = createStore<MovieReview | null>(null);
  const $ownershipLoaded = createStore(false);
  const $serverHasMore = createStore(false);
  const $pending = createStore(false);
  const $error = createStore(false);

  // The API returns the owner's review outside its ten-item page.
  const $reviews = combine($loadedReviews, $visibleCount, (reviews, count) => reviews.slice(0, count));
  const $hasMore = combine(
    $loadedReviews,
    $visibleCount,
    $serverHasMore,
    (reviews, count, serverHasMore) => serverHasMore || reviews.length > count,
  );
  const $sort = $request.map((request) => request?.sort ?? "best");

  sample({ clock: opened, fn: (movieId) => ({ movieId, sort: "best" as const }), target: restarted });

  sample({
    clock: sortChanged,
    source: $request,
    filter: (request, sort) => request !== null && request.sort !== sort,
    fn: (request, sort) => ({ movieId: request!.movieId, sort }),
    target: restarted,
  });

  sample({
    clock: [refreshed, ownChanged],
    source: $request,
    filter: (request) => request !== null,
    fn: (request) => ({ movieId: request!.movieId, sort: request!.sort }),
    target: restarted,
  });

  sample({
    clock: restarted,
    source: $revision,
    fn: (revision, request) => ({ ...request, page: 1, revision: revision + 1 }),
    target: requested,
  });

  const moreRequested = sample({
    clock: morePressed,
    source: {
      request: $request,
      pending: $pending,
      hasMore: $hasMore,
      serverHasMore: $serverHasMore,
      error: $error,
    },
    filter: ({ request, pending, hasMore, error }) => request !== null && !pending && hasMore && !error,
  });

  sample({
    clock: moreRequested,
    filter: ({ serverHasMore }) => serverHasMore,
    fn: ({ request }) => ({ ...request!, page: request!.page + 1 }),
    target: requested,
  });

  sample({
    clock: moreRequested,
    source: $visibleCount,
    filter: (_, { serverHasMore }) => !serverHasMore,
    fn: (count) => count + PAGE_SIZE,
    target: $visibleCount,
  });

  sample({
    clock: retryPressed,
    source: { request: $request, pending: $pending, error: $error },
    filter: ({ request, pending, error }) => request !== null && !pending && error,
    fn: ({ request }) => request!,
    target: requested,
  });

  sample({ clock: requested, fn: ({ revision }) => revision, target: $revision });

  sample({ clock: closed, source: $revision, fn: (revision) => revision + 1, target: $revision });

  sample({ clock: requested, target: $request });

  sample({ clock: [restarted, closed], fn: () => [], target: $loadedReviews });

  sample({ clock: [restarted, closed], fn: () => ({}), target: $updatedReviews });

  sample({ clock: [restarted, closed], fn: () => 0, target: $visibleCount });

  sample({ clock: [opened, refreshed, closed], fn: () => null, target: $ownReview });

  sample({ clock: [opened, refreshed, closed], fn: () => false, target: $ownershipLoaded });

  sample({ clock: [restarted, closed], fn: () => false, target: $serverHasMore });

  sample({ clock: [requested, closed], fn: () => false, target: $error });

  sample({ clock: requested, fn: () => true, target: $pending });

  sample({ clock: closed, fn: () => false, target: $pending });

  sample({ clock: closed, fn: () => null, target: $request });

  sample({ clock: requested, target: reviewsMutation.start });

  const succeeded = sample({
    clock: reviewsMutation.finished.success,
    source: $request,
    filter: (request, { params }) => request?.revision === params.revision && request.page === params.page,
    fn: (_, response) => response,
  });

  const firstPageLoaded = sample({
    clock: succeeded,
    filter: ({ params }) => params.page === 1,
    fn: ({ params, result }) => ({ movieId: params.movieId, ownReview: result.own_review ?? null }),
  });

  sample({ clock: firstPageLoaded, fn: ({ ownReview }) => ownReview, target: $ownReview });

  sample({ clock: ownChanged, target: $ownReview });

  sample({
    clock: reviewChanged,
    source: $ownReview,
    filter: (ownReview, review) => ownReview?.review_id === review.review_id,
    fn: (_, review) => review,
    target: $ownReview,
  });

  sample({ clock: [firstPageLoaded, ownChanged], fn: () => true, target: $ownershipLoaded });

  const failed = sample({
    clock: reviewsMutation.finished.failure,
    source: $request,
    filter: (request, { params }) => request?.revision === params.revision && request.page === params.page,
  });

  sample({
    clock: succeeded,
    source: { reviews: $loadedReviews, updatedReviews: $updatedReviews },
    fn: ({ reviews, updatedReviews }, { params, result }) => {
      const combined = params.page === 1 ? result.reviews : [...reviews, ...result.reviews];

      // Reactions can change between page requests, moving a review across the page boundary.
      return [...new Map(combined.map((review) => [review.review_id, review])).values()].map(
        (review) => updatedReviews[review.review_id] ?? review,
      );
    },
    target: $loadedReviews,
  });

  sample({
    clock: reviewChanged,
    source: $loadedReviews,
    fn: (reviews, updated) => reviews.map((review) => (review.review_id === updated.review_id ? updated : review)),
    target: $loadedReviews,
  });

  sample({
    clock: reviewChanged,
    source: $updatedReviews,
    fn: (reviews, updated) => ({ ...reviews, [updated.review_id]: updated }),
    target: $updatedReviews,
  });

  sample({
    clock: succeeded,
    source: $visibleCount,
    fn: (count, { params, result }) =>
      params.page === 1 ? PAGE_SIZE - Number(Boolean(result.own_review)) : count + PAGE_SIZE,
    target: $visibleCount,
  });

  sample({ clock: succeeded, fn: ({ result }) => result.has_more, target: $serverHasMore });

  sample({ clock: [succeeded, failed], fn: () => false, target: $pending });

  sample({ clock: failed, fn: () => true, target: $error });

  return {
    inputs: { opened, closed, sortChanged, morePressed, retryPressed, refreshed, ownChanged, reviewChanged },
    outputs: {
      $reviews: readonly($reviews),
      $ownReview: readonly($ownReview),
      $ownershipLoaded: readonly($ownershipLoaded),
      firstPageLoaded,
      $hasMore: readonly($hasMore),
      $pending: readonly($pending),
      $error: readonly($error),
      $sort,
    },
    __: { reviewsMutation },
  };
});
