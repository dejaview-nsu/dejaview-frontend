import { createMovieIntentStorage } from "@/entities/session";

export type MovieListIntent = {
  movieId: string;
  list: "want_to_watch" | "watched";
  selected: boolean;
};

export const MOVIE_LIST_INTENT_KEY = "dejaview:movie-list-intent";

export const isMovieListIntent = (value: unknown): value is MovieListIntent => {
  if (typeof value !== "object" || value === null) return false;

  const intent = value as Partial<MovieListIntent>;

  return (
    typeof intent.movieId === "string" &&
    /^[1-9]\d*$/.test(intent.movieId) &&
    Number.isSafeInteger(Number(intent.movieId)) &&
    (intent.list === "want_to_watch" || intent.list === "watched") &&
    typeof intent.selected === "boolean"
  );
};

export const { createRecord: createStoredIntent, saveRecord: saveMovieListIntent } = createMovieIntentStorage(
  MOVIE_LIST_INTENT_KEY,
  isMovieListIntent,
);
