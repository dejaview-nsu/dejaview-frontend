import {
  type ApiRequest,
  callApi,
  type MovieCard,
  type UserMovieState,
  zMovieCard,
  zUserMovieState,
} from "@/shared/api";

export const movieRequest = (movieId: string): ApiRequest<MovieCard> => ({
  method: "GET",
  path: `/movies/${movieId}`,
  schema: zMovieCard,
  onUnauthorized: "guest",
});

export const userMovieStateRequest = (movieId: string): ApiRequest<UserMovieState> => ({
  method: "GET",
  path: `/users/me/movies/${movieId}`,
  schema: zUserMovieState,
  onUnauthorized: "guest",
});

export const getMovie = (movieId: string) => callApi(movieRequest(movieId));

export const getUserMovieState = (movieId: string) => callApi(userMovieStateRequest(movieId));
