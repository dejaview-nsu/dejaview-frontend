import { stringifyQuery } from "@effector/router";
import { createFactory, invoke } from "@withease/factories";
import { combine, createEvent, sample } from "effector";

import { createReviewEditor } from "@/features/review-editor";

import { $$session } from "@/entities/session";

import { router, routes } from "@/shared/routes";

import { type createMoviePageFactory } from "./movie";

export const createMovieReviewActions = createFactory(($$movie: ReturnType<typeof createMoviePageFactory>) => {
  const $$editor = invoke(createReviewEditor);

  const addPressed = createEvent();
  const editPressed = createEvent();
  const deletePressed = createEvent();
  const returnHandled = createEvent();

  const { $movie } = $$movie.outputs;
  const { $ownReview, $ownershipLoaded, firstPageLoaded } = $$movie.$$reviews.outputs;
  const { $status } = $$session.outputs;

  const $canAdd = combine(
    $status,
    $ownershipLoaded,
    $ownReview,
    $$editor.outputs.$mode,
    (status, loaded, own, mode) =>
      mode === null && (status === "guest" || (status === "authenticated" && loaded && !own)),
  );
  const $editable = combine($movie, $ownReview, $status, $$editor.outputs.$mode, (movie, review, status, mode) =>
    movie && review && status === "authenticated" && mode === null ? { movieId: movie.movie_id, review } : null,
  );

  const adding = sample({ clock: addPressed, filter: $canAdd });

  sample({
    clock: adding,
    source: { status: $status, movie: $movie },
    filter: ({ status, movie }) => status === "authenticated" && movie !== null,
    fn: ({ movie }) => movie!.movie_id,
    target: $$editor.inputs.createOpened,
  });

  // Keeping the intent in the return URL also covers registration and external OIDC redirects.
  const loginFromMovie = sample({
    clock: adding,
    source: { status: $status, movie: $movie, query: router.$query },
    filter: ({ status, movie }) => status === "guest" && movie !== null,
    fn: ({ movie, query }) => ({
      path: `/movies/${movie!.movie_id}`,
      query: { ...query, review: "new" },
      replace: true,
    }),
  });

  sample({ clock: loginFromMovie, target: router.navigate });

  sample({
    clock: loginFromMovie,
    fn: ({ path, query }) => ({ path: `${path}?${stringifyQuery(query)}`, replace: false }),
    target: $$session.inputs.loginRequired,
  });

  const resumed = sample({
    clock: firstPageLoaded,
    source: { path: router.$path, query: router.$query, status: $status },
    filter: ({ path, query, status }, { movieId }) =>
      path === `/movies/${movieId}` && query.review === "new" && status === "authenticated",
    fn: (_, result) => result,
  });

  sample({
    clock: resumed,
    filter: ({ ownReview }) => !ownReview,
    fn: ({ movieId }) => Number(movieId),
    target: $$editor.inputs.createOpened,
  });

  sample({ clock: resumed, target: returnHandled });

  sample({
    clock: $$session.outputs.loginDialogDismissed,
    filter: routes.movie.$isOpened,
    target: returnHandled,
  });

  sample({
    clock: returnHandled,
    source: { path: router.$path, query: router.$query },
    filter: ({ path, query }) => path !== null && query.review === "new",
    fn: ({ path, query }) => ({
      path: path!,
      query: Object.fromEntries(Object.entries(query).filter(([key]) => key !== "review")),
      replace: true,
    }),
    target: router.navigate,
  });

  sample({
    clock: editPressed,
    source: $editable,
    filter: (target) => target !== null,
    target: $$editor.inputs.editOpened,
  });

  sample({
    clock: deletePressed,
    source: $editable,
    filter: (target) => target !== null,
    target: $$editor.inputs.deleteOpened,
  });

  sample({
    clock: [$$movie.$$reviews.inputs.closed, $$session.outputs.$user.map((user) => user?.username ?? null)],
    target: $$editor.inputs.deactivated,
  });

  sample({
    clock: $$editor.outputs.saved,
    fn: ({ review }) => review,
    target: $$movie.$$reviews.inputs.ownChanged,
  });

  sample({ clock: $$editor.outputs.deleted, fn: () => null, target: $$movie.$$reviews.inputs.ownChanged });

  sample({
    clock: $$editor.outputs.invalidated,
    source: $movie,
    filter: (movie, change) => movie !== null && movie.movie_id === change.movieId,
    target: $$movie.$$reviews.inputs.refreshed,
  });

  return {
    inputs: { addPressed, editPressed, deletePressed },
    outputs: { $canAdd, $canEdit: $editable.map(Boolean) },
    $$editor,
  };
});
