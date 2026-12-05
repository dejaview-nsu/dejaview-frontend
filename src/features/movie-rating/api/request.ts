import { onAbort } from "@farfetched/core";

import { movieRequest, userMovieStateRequest } from "@/entities/movie";

import { callApi, sendApiRequest, type SetMovieRatingData, zNoContent } from "@/shared/api";

export const readRating = async (movieId: string) => {
  const controller = new AbortController();
  onAbort(() => controller.abort());

  const [movie, state] = await Promise.all([
    sendApiRequest({ ...movieRequest(movieId), signal: controller.signal }),
    sendApiRequest({ ...userMovieStateRequest(movieId), signal: controller.signal }),
  ]);

  return { movie, state };
};

export const writeRating = (movieId: string, score: number | null) => {
  const body: SetMovieRatingData["body"] | undefined = score === null ? undefined : { score };

  return callApi({
    method: body ? "PUT" : "DELETE",
    path: `/movies/${movieId}/rating`,
    body,
    schema: zNoContent,
    onUnauthorized: "guest",
  });
};
