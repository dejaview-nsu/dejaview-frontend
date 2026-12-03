import { concurrency, createMutation } from "@farfetched/core";
import { createFactory, invoke } from "@withease/factories";
import { combine, createEvent, createStore, sample, type Store, type Unit } from "effector";
import { readonly } from "patronum";

import { $$session } from "@/entities/session";

import { isSessionError, sessionRequired, toApiError } from "@/shared/api";

import { readRating, writeRating } from "../api/request";

type Target = { movieId: string; title: string };
type Write = { movieId: string; score: number | null; revision: number };
type Rating = Awaited<ReturnType<typeof readRating>>;

export const createMovieRatingFactory = createFactory(
  ({ $authenticated, sessionChanged }: { $authenticated: Store<boolean>; sessionChanged: Unit<void> }) => {
    const opened = createEvent<Target>();
    const closed = createEvent();
    const retried = createEvent();
    const scoreSelected = createEvent<number | null>();
    const readRequested = createEvent<Target>();
    const writeRequested = createEvent<Write>();
    const reset = createEvent();

    const read = createMutation({ name: "movieRating.read", handler: ({ movieId }: Target) => readRating(movieId) });
    const write = createMutation({
      name: "movieRating.write",
      handler: ({ movieId, score }: Write) => writeRating(movieId, score),
    });
    const sync = createMutation({ name: "movieRating.sync", handler: ({ movieId }: Write) => readRating(movieId) });

    const $target = createStore<Target | null>(null);
    const $rating = createStore<Rating | null>(null);
    const $error = createStore<string | null>(null);
    const $needsRead = createStore(false);
    const $revision = createStore(0);
    const $pending = createStore<string[]>([]);

    const $saving = combine(
      $target,
      $pending,
      (target, pending) => target !== null && pending.includes(target.movieId),
    );

    sample({ clock: sessionChanged, target: reset });

    concurrency(read, { strategy: "TAKE_LATEST", abortAll: closed });
    concurrency(write, { strategy: "TAKE_EVERY", abortAll: reset });
    concurrency(sync, { strategy: "TAKE_EVERY", abortAll: reset });

    sample({ clock: reset, target: closed });

    sample({ clock: reset, source: $revision, fn: (revision) => revision + 1, target: $revision });

    sample({ clock: reset, fn: () => [], target: $pending });

    const accepted = sample({ clock: opened, filter: $authenticated });

    sample({ clock: accepted, target: $target });

    sample({ clock: closed, fn: () => null, target: $target });

    sample({ clock: [accepted, closed], fn: () => null, target: [$rating, $error] });

    sample({ clock: [accepted, closed], fn: () => false, target: $needsRead });

    sample({
      clock: [accepted, retried],
      source: { target: $target, saving: $saving },
      filter: ({ target, saving }) => target !== null && !saving,
      fn: ({ target }) => target!,
      target: readRequested,
    });

    sample({ clock: readRequested, fn: () => null, target: $error });

    sample({ clock: readRequested, target: read.start });

    const readSucceeded = sample({
      clock: read.finished.success,
      source: $target,
      filter: (target, { params }) => target === params,
      fn: (_, { result }) => result,
    });

    const readFailed = sample({
      clock: read.finished.failure,
      source: $target,
      filter: (target, { params }) => target === params,
      fn: (_, { error }) => toApiError(error),
    });

    sample({
      clock: scoreSelected,
      source: { target: $target, rating: $rating, saving: $saving, needsRead: $needsRead, revision: $revision },
      filter: ({ target, rating, saving, needsRead }, score) =>
        target !== null &&
        rating !== null &&
        !saving &&
        !needsRead &&
        score !== rating.state.user_rating &&
        (score === null || (Number.isInteger(score) && score >= 1 && score <= 10)),
      fn: ({ target, revision }, score) => ({ movieId: target!.movieId, score, revision }),
      target: writeRequested,
    });

    sample({
      clock: writeRequested,
      source: $pending,
      fn: (pending, { movieId }) => [...pending, movieId],
      target: $pending,
    });

    sample({ clock: writeRequested, fn: () => null, target: $error });

    sample({ clock: writeRequested, target: write.start });

    const saved = sample({
      clock: write.finished.success,
      source: $revision,
      filter: (revision, { params }) => revision === params.revision,
      fn: (_, { params }) => params,
    });

    sample({ clock: saved, target: sync.start });

    const writeFailed = sample({
      clock: write.finished.failure,
      source: $revision,
      filter: (revision, { params }) => revision === params.revision,
      fn: (_, { params, error }) => ({ movieId: params.movieId, error: toApiError(error) }),
    });

    const syncSucceeded = sample({
      clock: sync.finished.success,
      source: $revision,
      filter: (revision, { params }) => revision === params.revision,
      fn: (_, { result }) => result,
    });

    const syncFailed = sample({
      clock: sync.finished.failure,
      source: $revision,
      filter: (revision, { params }) => revision === params.revision,
      fn: (_, { params, error }) => ({ movieId: params.movieId, score: params.score, error: toApiError(error) }),
    });

    sample({
      clock: [writeFailed, syncFailed, syncSucceeded.map(({ movie }) => ({ movieId: String(movie.movie_id) }))],
      source: $pending,
      fn: (pending, { movieId }) => pending.filter((id) => id !== movieId),
      target: $pending,
    });

    const updated = sample({ clock: [readSucceeded, syncSucceeded] });

    const editorUpdated = sample({
      clock: updated,
      source: $target,
      filter: (target, { movie }) => target?.movieId === String(movie.movie_id),
      fn: (_, rating) => rating,
    });

    sample({ clock: editorUpdated, target: $rating });

    sample({ clock: editorUpdated, fn: () => false, target: $needsRead });

    const editorSyncFailed = sample({
      clock: syncFailed,
      source: $target,
      filter: (target, { movieId }) => target?.movieId === movieId,
      fn: (_, failure) => failure,
    });

    sample({ clock: editorSyncFailed, fn: () => true, target: $needsRead });

    sample({
      clock: editorSyncFailed,
      fn: ({ score }) =>
        score === null
          ? "Оценка удалена. Не удалось обновить данные фильма."
          : "Оценка сохранена. Не удалось обновить данные фильма.",
      target: $error,
    });

    sample({
      clock: writeFailed,
      source: $target,
      filter: (target, { movieId }) => target?.movieId === movieId,
      fn: (_, { error }) => error.message,
      target: $error,
    });

    sample({ clock: readFailed, fn: (error) => error.message, target: $error });

    sample({
      clock: [readFailed, writeFailed.map(({ error }) => error), syncFailed.map(({ error }) => error)],
      filter: isSessionError,
      target: sessionRequired,
    });

    return {
      inputs: { opened, closed, retried, scoreSelected },
      outputs: {
        $target: readonly($target),
        $rating: readonly($rating),
        $error: readonly($error),
        $needsRead: readonly($needsRead),
        $loading: read.$pending,
        $saving,
        saved,
        updated,
      },
      __: { read, write, sync },
    };
  },
);

export const $$movieRating = invoke(createMovieRatingFactory, {
  $authenticated: $$session.outputs.$isAuthenticated,
  sessionChanged: $$session.outputs.sessionChanged,
});
