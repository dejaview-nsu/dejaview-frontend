import { concurrency, createMutation, onAbort } from "@farfetched/core";
import { createFactory } from "@withease/factories";
import { createEvent, createStore, sample } from "effector";
import { readonly } from "patronum";

import { getMyReviews, isSessionError, type MyReviewItem, toApiError, type UserListMovie } from "@/shared/api";

import { getListMovies, type ListQuery, type ListSort } from "../api/request";
import { countPages } from "../lib/pagination";

type Status = "idle" | "loading" | "ready" | "failed";
type CollectionQuery<List extends string> = Omit<ListQuery, "list"> & { list: List };
type Request<List extends string> = {
  query: CollectionQuery<List>;
  revision: number;
  silent: boolean;
  fullTotal: number | null;
  resetTotal?: boolean;
};
type Removal<List extends string> = { list: List; movieId: number; reconcile?: boolean };

const isSameQuery = (left: CollectionQuery<string> | null, right: CollectionQuery<string>) =>
  left !== null &&
  left.list === right.list &&
  left.sort === right.sort &&
  left.q === right.q &&
  left.page === right.page;

const createCollectionModel = <List extends string, Item>({
  loadPage,
  movieIdOf,
  updateRating,
}: {
  loadPage: (query: CollectionQuery<List>, signal: AbortSignal) => Promise<{ items: Item[]; total: number }>;
  movieIdOf: (item: Item) => number;
  updateRating?: (item: Item, score: number | null) => Item;
}) => {
  const opened = createEvent<CollectionQuery<List>>();
  const closed = createEvent();
  const retryPressed = createEvent();
  const refreshed = createEvent();
  const pageSelected = createEvent<number>();
  const sortSelected = createEvent<ListSort>();
  const draftChanged = createEvent<string>();
  const searchSubmitted = createEvent();
  const searchCleared = createEvent();
  const movieRemoved = createEvent<Removal<List>>();
  const ratingChanged = createEvent<{ movieId: string; score: number | null }>();
  const loadStarted = createEvent<Request<List>>();

  const listMutation = createMutation({
    name: "profile.list",
    handler: async ({ query, fullTotal }: Request<List>) => {
      const controller = new AbortController();
      onAbort(() => controller.abort());

      let result = await loadPage(query, controller.signal);

      while (query.page > Math.max(1, countPages(result.total)) && !controller.signal.aborted) {
        query = { ...query, page: Math.max(1, countPages(result.total)) };
        if (result.total === 0) break;
        result = await loadPage(query, controller.signal);
      }

      if (!query.q) fullTotal = result.total;
      if (query.q && result.total === 0 && fullTotal === null && !controller.signal.aborted) {
        fullTotal = (await loadPage({ ...query, q: "", page: 1 }, controller.signal)).total;
      }

      return { ...result, query, fullTotal };
    },
  });

  const $query = createStore<CollectionQuery<List> | null>(null);
  const $revision = createStore(0);
  const $items = createStore<Item[]>([]);
  const $total = createStore(0);
  const $status = createStore<Status>("idle");

  const $refreshFailed = createStore(false);

  const $draft = createStore("");
  const $fullTotal = createStore<number | null>(null);

  const $pageCount = $total.map(countPages);

  sample({
    clock: pageSelected,
    source: { query: $query, pages: $pageCount },
    filter: ({ query, pages }, page) =>
      query !== null && Number.isSafeInteger(page) && page >= 1 && page <= pages && page !== query.page,
    fn: ({ query }, page) => ({ ...query!, page }),
    target: opened,
  });

  sample({
    clock: sortSelected,
    source: $query,
    filter: (query, sort) => query !== null && query.sort !== sort,
    fn: (query, sort) => ({ ...query!, sort, page: 1 }),
    target: opened,
  });

  sample({ clock: draftChanged, target: $draft });

  sample({ clock: [closed, searchCleared], fn: () => "", target: $draft });

  sample({
    clock: [searchSubmitted, searchCleared],
    source: { query: $query, draft: $draft },
    filter: ({ query }) => query !== null,
    fn: ({ query, draft }) => ({ ...query!, q: draft.trim(), page: 1 }),
    target: opened,
  });

  concurrency(listMutation, { strategy: "TAKE_LATEST", abortAll: closed });

  sample({
    clock: opened,
    source: { query: $query, revision: $revision, fullTotal: $fullTotal },
    filter: ({ query }, next) => !isSameQuery(query, next),
    fn: ({ query: previous, revision, fullTotal }, query) => ({
      query,
      revision: revision + 1,
      silent: false,
      fullTotal: previous?.list === query.list ? fullTotal : null,
      resetTotal: previous?.list !== query.list || previous.q !== query.q,
    }),
    target: loadStarted,
  });

  sample({
    clock: refreshed,
    source: { query: $query, revision: $revision, status: $status },
    filter: ({ query }) => query !== null,
    fn: ({ query, revision, status }) => ({
      query: query!,
      revision: revision + 1,
      silent: status === "ready",
      fullTotal: null,
    }),
    target: loadStarted,
  });

  sample({
    clock: retryPressed,
    source: {
      query: $query,
      revision: $revision,
      status: $status,
      fullTotal: $fullTotal,
      refreshFailed: $refreshFailed,
    },
    filter: ({ query, status, refreshFailed }) => query !== null && (status === "failed" || refreshFailed),
    fn: ({ query, revision, fullTotal, refreshFailed }) => ({
      query: query!,
      revision: revision + 1,
      silent: refreshFailed,
      fullTotal,
    }),
    target: loadStarted,
  });

  sample({
    clock: loadStarted,
    filter: ({ resetTotal }) => resetTotal === true,
    fn: () => 0,
    target: $total,
  });

  sample({ clock: loadStarted, fn: ({ query }) => query, target: $query });

  sample({ clock: loadStarted, fn: ({ revision }) => revision, target: $revision });

  const reloadStarted = sample({ clock: loadStarted, filter: ({ silent }) => !silent });

  sample({ clock: reloadStarted, fn: () => "loading" as const, target: $status });

  sample({ clock: reloadStarted, fn: () => [], target: $items });

  sample({ clock: loadStarted, fn: ({ fullTotal }) => fullTotal, target: $fullTotal });

  sample({ clock: [loadStarted, closed], fn: () => false, target: $refreshFailed });

  sample({ clock: loadStarted, target: listMutation.start });

  const loaded = sample({
    clock: listMutation.finished.success,
    source: $revision,
    filter: (revision, { params }) => revision === params.revision,
    fn: (_, { result }) => result,
  });

  sample({ clock: loaded, fn: ({ query }) => query, target: $query });

  sample({ clock: loaded, fn: ({ fullTotal }) => fullTotal, target: $fullTotal });

  sample({ clock: loaded, fn: ({ items }) => items, target: $items });

  sample({ clock: loaded, fn: ({ total }) => total, target: $total });

  sample({ clock: loaded, fn: () => "ready" as const, target: $status });

  const loadFailed = sample({
    clock: listMutation.finished.failure,
    source: $revision,
    filter: (revision, { params, error }) => revision === params.revision && !isSessionError(toApiError(error)),
    fn: (_, { params }) => params,
  });

  sample({
    clock: loadFailed,
    filter: ({ silent }) => !silent,
    fn: () => "failed" as const,
    target: $status,
  });

  sample({
    clock: loadFailed,
    filter: ({ silent }) => silent,
    fn: () => true,
    target: $refreshFailed,
  });

  const removalApplied = sample({
    clock: movieRemoved,
    source: {
      query: $query,
      items: $items,
      total: $total,
      status: $status,
      pending: listMutation.$pending,
      refreshFailed: $refreshFailed,
      revision: $revision,
      fullTotal: $fullTotal,
    },
    filter: ({ query }, { list }) => query?.list === list,
    fn: ({ query, items, total, status, pending, refreshFailed, revision, fullTotal }, { movieId, reconcile }) => {
      const current = query!;
      const remaining = items.filter((item) => movieIdOf(item) !== movieId);
      const visible = remaining.length !== items.length;
      const nextTotal = visible ? total - 1 : total;
      const knownTotal = reconcile || fullTotal === null ? null : Math.max(0, fullTotal - 1);
      return {
        query: current,
        revision: revision + 1,
        silent: status === "ready" && remaining.length > 0,
        items: remaining,
        total: nextTotal,
        fullTotal: knownTotal,
        complete:
          !reconcile &&
          status === "ready" &&
          !pending &&
          !refreshFailed &&
          current.page === 1 &&
          visible &&
          items.length === total &&
          (!current.q || nextTotal > 0 || knownTotal !== null),
      };
    },
  });

  sample({ clock: removalApplied, fn: ({ items }) => items, target: $items });

  sample({ clock: removalApplied, fn: ({ total }) => total, target: $total });

  sample({ clock: removalApplied, fn: ({ fullTotal }) => fullTotal, target: $fullTotal });

  sample({
    clock: removalApplied,
    filter: ({ complete }) => !complete,
    fn: ({ query, revision, silent, fullTotal }) => ({ query, revision, silent, fullTotal }),
    target: loadStarted,
  });

  const ratingRemoved = sample({
    clock: ratingChanged,
    source: $query,
    filter: (query, { score }) => query?.list === "ratings" && score === null,
    fn: (query, { movieId }) => ({ list: query!.list, movieId: Number(movieId), reconcile: true }),
  });

  sample({ clock: ratingRemoved, target: movieRemoved });

  const ratingRefreshed = sample({
    clock: ratingChanged,
    source: $query,
    filter: (query, { score }) => query !== null && (query.list !== "ratings" || score !== null),
    fn: (_, change) => change,
  });

  sample({
    clock: ratingRefreshed,
    source: $items,
    fn: (items, { movieId, score }) =>
      items.map((item) => (String(movieIdOf(item)) === movieId && updateRating ? updateRating(item, score) : item)),
    target: $items,
  });

  sample({
    clock: ratingRefreshed,
    source: { query: $query, revision: $revision, fullTotal: $fullTotal, status: $status },
    filter: ({ query }) => query !== null,
    fn: ({ query, revision, fullTotal, status }) => ({
      query: query!,
      revision: revision + 1,
      fullTotal: query!.list === "ratings" ? null : fullTotal,
      silent: status === "ready",
    }),
    target: loadStarted,
  });

  sample({ clock: closed, source: $revision, fn: (revision) => revision + 1, target: $revision });

  sample({ clock: closed, fn: () => null, target: [$query, $fullTotal] });

  sample({ clock: closed, fn: () => [], target: $items });

  sample({ clock: closed, fn: () => 0, target: $total });

  sample({ clock: closed, fn: () => "idle" as const, target: $status });

  return {
    inputs: {
      opened,
      closed,
      retryPressed,
      refreshed,
      movieRemoved,
      ratingChanged,
      pageSelected,
      sortSelected,
      draftChanged,
      searchSubmitted,
      searchCleared,
    },
    outputs: {
      $query: readonly($query),
      $items: readonly($items),
      $total: readonly($total),
      $status: readonly($status),
      $refreshFailed: readonly($refreshFailed),
      $draft: readonly($draft),
      $fullTotal: readonly($fullTotal),
      $pageCount,
    },
    __: { listMutation },
  };
};

export const createProfileListFactory = createFactory(() => {
  const $$collection = createCollectionModel<ListQuery["list"], UserListMovie>({
    loadPage: async (query, signal) => {
      const { movies, total } = await getListMovies(query, signal);
      return { items: movies, total };
    },
    movieIdOf: (movie) => movie.movie_id,
    updateRating: (movie, score) => ({ ...movie, user_rating: score }),
  });

  return { ...$$collection, outputs: { ...$$collection.outputs, $movies: $$collection.outputs.$items } };
});

export const createProfileReviewsFactory = createFactory(() =>
  createCollectionModel<"reviews", MyReviewItem>({
    loadPage: ({ page, sort, q }, signal) => getMyReviews({ page, sort, query: q, signal }),
    movieIdOf: ({ movie }) => movie.movie_id,
  }),
);
