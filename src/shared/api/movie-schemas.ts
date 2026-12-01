import type { z } from "zod";

import { zMovieCard as movieCard, zUserMovieState as userMovieState } from "./generated/zod.gen";

// The card and list controls also serve deployments that predate the separate ratings API.
export const zMovieCard = movieCard.partial({ average_rating: true, ratings_count: true });
export type MovieCard = z.infer<typeof zMovieCard>;

export const zUserMovieState = userMovieState.partial({ user_rating: true });
export type UserMovieState = z.infer<typeof zUserMovieState>;
