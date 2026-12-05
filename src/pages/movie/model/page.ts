import { invoke } from "@withease/factories";
import { createEvent, createStore, sample } from "effector";

import { $$listRemoval, $$movieListIntent, createMovieListsFactory } from "@/features/movie-lists";
import { $$movieRating, $$movieRatingIntent } from "@/features/movie-rating";

import { $$session } from "@/entities/session";

import { isSessionError } from "@/shared/api";
import { routes } from "@/shared/routes";

import { createMoviePageFactory } from "./movie";
import { createMovieReviewActions } from "./review-actions";
import { createMovieReviewReactions } from "./review-reactions";

export const $$movie = invoke(createMoviePageFactory);
export const $$reviewActions = invoke(createMovieReviewActions, $$movie);
export const $$reviewReactions = invoke(createMovieReviewReactions, $$movie);
export const $$movieLists = invoke(createMovieListsFactory);

export const ratingSelected = createEvent<number | null>();
export const ratingSyncRetried = createEvent();

export const $ratingFailure = createStore<{ message: string; sync?: { movieId: string; score: number | null } } | null>(
  null,
);

sample({
  clock: [routes.movie.opened, routes.movie.updated],
  source: routes.movie.$params,
  fn: ({ movieId }) => movieId,
  target: $$movie.inputs.opened,
});

sample({ clock: routes.movie.closed, target: $$movie.inputs.closed });

sample({ clock: [routes.movie.closed, routes.movie.updated], target: $$movieRating.inputs.closed });

const ratingAuthRequired = sample({
  clock: ratingSelected,
  source: { state: $$movieLists.outputs.$state, status: $$session.outputs.$status, open: routes.movie.$isOpened },
  filter: ({ state, status, open }, score) =>
    open &&
    status === "guest" &&
    state.movieId !== null &&
    score !== null &&
    Number.isInteger(score) &&
    score >= 1 &&
    score <= 10,
  fn: ({ state }, score) => ({ movieId: state.movieId!, score: score! }),
});

sample({ clock: ratingAuthRequired, target: $$movieRatingIntent.inputs.requested });

sample({ clock: ratingAuthRequired, target: $$session.inputs.loginPressed });

sample({
  clock: ratingSelected,
  source: { state: $$movieLists.outputs.$state, failure: $ratingFailure, open: routes.movie.$isOpened },
  filter: ({ state, failure, open }, score) =>
    open &&
    state.authenticated &&
    state.membership !== null &&
    state.movieId !== null &&
    !failure?.sync &&
    state.membership.user_rating !== score,
  fn: ({ state }, score) => ({ movieId: state.movieId!, score }),
  target: $$movieRating.inputs.submitted,
});

const ratingResumed = sample({
  clock: [$$movieLists.outputs.$state, $$movieRatingIntent.outputs.$intent],
  source: {
    state: $$movieLists.outputs.$state,
    intent: $$movieRatingIntent.outputs.$intent,
    open: routes.movie.$isOpened,
  },
  filter: ({ state, intent, open }) =>
    open && intent !== null && state.authenticated && state.membership !== null && state.movieId === intent.movieId,
  fn: ({ intent }) => intent!,
});

sample({ clock: ratingResumed, target: [$$movieRatingIntent.inputs.consumed, $$movieRating.inputs.submitted] });

sample({
  clock: $$movieRating.outputs.writeFailed,
  source: { params: routes.movie.$params, open: routes.movie.$isOpened },
  filter: ({ params, open }, { movieId, error }) => open && params.movieId === movieId && !isSessionError(error),
  fn: (_, { error }) => ({ message: error.message }),
  target: $ratingFailure,
});

sample({
  clock: $$movieRating.outputs.syncFailed,
  source: { params: routes.movie.$params, open: routes.movie.$isOpened },
  filter: ({ params, open }, { movieId, error }) => open && params.movieId === movieId && !isSessionError(error),
  fn: (_, { movieId, score }) => ({
    message:
      score === null
        ? "Оценка удалена. Не удалось обновить данные фильма."
        : "Оценка сохранена. Не удалось обновить данные фильма.",
    sync: { movieId, score },
  }),
  target: $ratingFailure,
});

sample({
  clock: ratingSyncRetried,
  source: $ratingFailure,
  filter: (failure) => failure?.sync !== undefined,
  fn: (failure) => failure!.sync!,
  target: $$movieRating.inputs.refreshRequested,
});

sample({
  clock: [routes.movie.closed, routes.movie.updated, $$session.outputs.sessionChanged],
  fn: () => null,
  target: $ratingFailure,
});

sample({
  clock: $$movieRating.outputs.updated,
  source: routes.movie.$params,
  filter: ({ movieId }, { movie }) => movieId === String(movie.movie_id),
  fn: () => null,
  target: $ratingFailure,
});

sample({
  clock: $$listRemoval.outputs.removed,
  fn: ({ movieId }) => String(movieId),
  target: $$movieLists.inputs.membershipInvalidated,
});

sample({ clock: $$movieRating.outputs.saved, target: $$movieLists.inputs.personalRatingUpdated });

sample({
  clock: $$movieRating.outputs.updated,
  fn: ({ movie }) => movie,
  target: $$movie.inputs.ratingsUpdated,
});

sample({
  clock: $$movieRating.outputs.updated,
  fn: ({ movie, state }) => ({ movieId: String(movie.movie_id), score: state.user_rating }),
  target: $$movieLists.inputs.personalRatingUpdated,
});

sample({
  clock: [$$session.outputs.statusResolved, $$session.outputs.usernameUpdated],
  filter: routes.movie.$isOpened,
  target: $$movie.$$reviews.inputs.refreshed,
});

sample({
  clock: $$movie.outputs.$movie,
  filter: (movie) => movie !== null,
  fn: (movie) => String(movie!.movie_id),
  target: $$movieLists.inputs.opened,
});

sample({
  clock: $$movie.outputs.$movie,
  filter: (movie) => movie === null,
  target: $$movieLists.inputs.closed,
});

sample({
  clock: $$session.outputs.statusResolved,
  source: $$session.outputs.$user,
  fn: (user, status) => ({ status, userKey: user?.username ?? null }),
  target: $$movieLists.inputs.sessionChanged,
});

sample({ clock: $$movieLists.outputs.intentRequested, target: $$movieListIntent.inputs.requested });

sample({ clock: $$movieLists.outputs.intentConsumed, target: $$movieListIntent.inputs.consumed });

sample({ clock: $$movieLists.outputs.loginRequested, target: $$session.inputs.loginPressed });

sample({ clock: $$movieLists.outputs.guestDetected, target: $$session.inputs.sessionInvalidated });

sample({
  clock: [$$movieLists.outputs.$state, $$movieListIntent.outputs.$intent],
  source: { state: $$movieLists.outputs.$state, intent: $$movieListIntent.outputs.$intent },
  filter: ({ state, intent }) =>
    intent !== null && state.authenticated && state.canToggle && state.movieId === intent.movieId,
  fn: ({ intent }) => intent!,
  target: $$movieLists.inputs.resumeRequested,
});
