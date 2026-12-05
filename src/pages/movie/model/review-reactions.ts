import { concurrency, createMutation, onAbort } from "@farfetched/core";
import { createFactory } from "@withease/factories";
import { createEvent, createStore, merge, sample } from "effector";
import { readonly } from "patronum";

import { $$session } from "@/entities/session";

import {
  CLIENT_ERRORS,
  deleteReviewReaction,
  type MovieReview,
  type ReviewReaction,
  setReviewReaction,
  toApiError,
} from "@/shared/api";

import { type createMoviePageFactory } from "./movie";

type ReactionIntent = { reviewId: number; reaction: ReviewReaction };
type ReactionRequest = { review: MovieReview; reaction: ReviewReaction | null; revision: number };

const failureMessage = (code: string) => {
  switch (code) {
    case "REVIEW_REACTION_FORBIDDEN":
      return "Нельзя оценивать свой отзыв";
    case "REVIEW_NOT_FOUND":
      return "Отзыв уже удалён. Обновите страницу";
    case "RATE_LIMITED":
      return CLIENT_ERRORS.RATE_LIMITED;
    default:
      return "Не удалось сохранить реакцию. Попробуйте ещё раз";
  }
};

const applyReaction = ({ review, reaction }: ReactionRequest): MovieReview => ({
  ...review,
  my_reaction: reaction,
  likes: Math.max(0, review.likes - Number(review.my_reaction === "like") + Number(reaction === "like")),
  dislikes: Math.max(0, review.dislikes - Number(review.my_reaction === "dislike") + Number(reaction === "dislike")),
});

export const createMovieReviewReactions = createFactory(($$movie: ReturnType<typeof createMoviePageFactory>) => {
  const reactionPressed = createEvent<ReactionIntent>();
  const requested = createEvent<ReactionRequest>();

  const mutation = createMutation({
    name: "reviews.reaction",
    handler: async ({ review, reaction }: ReactionRequest) => {
      const controller = new AbortController();
      const request = { reviewId: review.review_id, signal: controller.signal };

      onAbort(() => controller.abort());

      if (reaction === null) {
        await deleteReviewReaction(request);
      } else {
        await setReviewReaction({ ...request, reaction });
      }
    },
  });

  const $revision = createStore(0);
  const $pending = createStore<Record<number, boolean>>({});
  const $errors = createStore<Record<number, string | null>>({});

  const { $reviews, $ownReview, $ownershipLoaded } = $$movie.$$reviews.outputs;
  const { $status, $user } = $$session.outputs;

  const reset = merge([
    $$movie.$$reviews.inputs.opened,
    $$movie.$$reviews.inputs.closed,
    $$movie.$$reviews.inputs.refreshed,
    $$movie.$$reviews.outputs.$sort,
    $$movie.$$reviews.inputs.ownChanged,
    $user.map((user) => user?.username ?? null),
  ]);

  concurrency(mutation, { strategy: "TAKE_EVERY", abortAll: reset });

  sample({ clock: reset, source: $revision, fn: (revision) => revision + 1, target: $revision });

  sample({ clock: reset, fn: () => ({}), target: [$pending, $errors] });

  const selected = sample({
    clock: reactionPressed,
    source: {
      reviews: $reviews,
      own: $ownReview,
      loaded: $ownershipLoaded,
      status: $status,
      pending: $pending,
      revision: $revision,
    },
    filter: ({ reviews, own, loaded, pending }, { reviewId }) =>
      loaded &&
      !pending[reviewId] &&
      own?.review_id !== reviewId &&
      reviews.some((review) => review.review_id === reviewId),
    fn: (state, intent) => ({ ...state, intent }),
  });

  sample({
    clock: selected,
    filter: ({ status }) => status === "guest",
    target: $$session.inputs.loginPressed,
  });

  sample({
    clock: selected,
    filter: ({ status }) => status === "authenticated",
    fn: ({ reviews, intent, revision }): ReactionRequest => {
      const review = reviews.find((item) => item.review_id === intent.reviewId)!;

      return { review, reaction: review.my_reaction === intent.reaction ? null : intent.reaction, revision };
    },
    target: requested,
  });

  sample({
    clock: requested,
    source: $pending,
    fn: (pending, { review }) => ({ ...pending, [review.review_id]: true }),
    target: $pending,
  });

  sample({
    clock: requested,
    source: $errors,
    fn: (errors, { review }) => ({ ...errors, [review.review_id]: null }),
    target: $errors,
  });

  sample({ clock: requested, target: mutation.start });

  const succeeded = sample({
    clock: mutation.finished.success,
    source: $revision,
    filter: (revision, { params }) => revision === params.revision,
    fn: (_, { params }) => params,
  });

  const failed = sample({
    clock: mutation.finished.failure,
    source: $revision,
    filter: (revision, { params }) => revision === params.revision,
    fn: (_, { params, error }) => ({ ...params, message: failureMessage(toApiError(error).code) }),
  });

  sample({
    clock: succeeded,
    source: $reviews,
    filter: (reviews, request) => reviews.some((review) => review.review_id === request.review.review_id),
    fn: (reviews, request) =>
      applyReaction({ ...request, review: reviews.find((review) => review.review_id === request.review.review_id)! }),
    target: $$movie.$$reviews.inputs.reviewChanged,
  });

  sample({
    clock: [succeeded, failed],
    source: $pending,
    fn: (pending, { review }) => ({ ...pending, [review.review_id]: false }),
    target: $pending,
  });

  sample({
    clock: failed,
    source: $errors,
    fn: (errors, { review, message }) => ({ ...errors, [review.review_id]: message }),
    target: $errors,
  });

  return {
    inputs: { reactionPressed },
    outputs: { $pending: readonly($pending), $errors: readonly($errors) },
    __: { mutation },
  };
});
