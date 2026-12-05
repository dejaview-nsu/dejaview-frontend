import { createFactory, invoke } from "@withease/factories";

import { createMovieAuthIntent } from "@/entities/session";

import { isMovieListIntent, MOVIE_LIST_INTENT_KEY } from "../lib/intent-storage";

export const createMovieListIntentFactory = createFactory(() =>
  createMovieAuthIntent(MOVIE_LIST_INTENT_KEY, isMovieListIntent),
);

export const $$movieListIntent = invoke(createMovieListIntentFactory);

export type { MovieListIntent } from "../lib/intent-storage";
