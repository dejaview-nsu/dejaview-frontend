import { createFactory, invoke } from "@withease/factories";

import { createMovieAuthIntent } from "@/entities/session";

type RatingIntent = { movieId: string; score: number };

const isRatingIntent = (value: unknown): value is RatingIntent => {
  if (typeof value !== "object" || value === null) return false;

  const { movieId, score } = value as Partial<RatingIntent>;

  return (
    typeof movieId === "string" &&
    /^[1-9]\d*$/.test(movieId) &&
    Number.isSafeInteger(Number(movieId)) &&
    typeof score === "number" &&
    Number.isInteger(score) &&
    score >= 1 &&
    score <= 10
  );
};

const createRatingIntentFactory = createFactory(() =>
  createMovieAuthIntent("dejaview:movie-rating-intent", isRatingIntent),
);

export const $$movieRatingIntent = invoke(createRatingIntentFactory);
