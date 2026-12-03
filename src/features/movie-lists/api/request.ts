import { callApi, type ListTypePath, type UnauthorizedPolicy, zNoContent } from "@/shared/api";

export const changeMovieList = ({
  movieId,
  list,
  selected,
  onUnauthorized = "guest",
}: {
  movieId: string;
  list: ListTypePath;
  selected: boolean;
  onUnauthorized?: UnauthorizedPolicy;
}) =>
  callApi({
    method: selected ? "PUT" : "DELETE",
    path: `/users/me/lists/${list}/${movieId}`,
    schema: zNoContent,
    onUnauthorized,
  });
