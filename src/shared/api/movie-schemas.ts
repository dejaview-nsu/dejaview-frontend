import type { z } from "zod";

import { zMovieCard as movieCard, zUserMovieState as userMovieState } from "./generated/zod.gen";

// The card and list controls also serve deployments that predate the separate ratings API.
export const zMovieCard = movieCard.extend({
  average_rating: movieCard.shape.average_rating.default(null),
  ratings_count: movieCard.shape.ratings_count.default(0),
});
export type MovieCard = z.infer<typeof zMovieCard>;

export const zUserMovieState = userMovieState.extend({
  user_rating: userMovieState.shape.user_rating.default(null),
});
export type UserMovieState = z.infer<typeof zUserMovieState>;
