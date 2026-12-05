import { callApi, type ListUserMoviesData, sendApiRequest, zUserListPage, zUserProfile } from "@/shared/api";

import { type ProfileList } from "../lib/tab";

export type ListSort = NonNullable<NonNullable<ListUserMoviesData["query"]>["sort"]>;

export type ListQuery = { list: ProfileList; sort: ListSort; q: string; page: number };

export const getProfile = () => callApi({ method: "GET", path: "/users/me", schema: zUserProfile });

export const getListMovies = ({ list, sort, q, page }: ListQuery, signal: AbortSignal) => {
  const search = new URLSearchParams({ sort, page: String(page) });

  if (q) search.set("q", q);

  const path = list === "ratings" ? "/users/me/ratings" : `/users/me/lists/${list}`;

  return sendApiRequest({ method: "GET", path: `${path}?${search}`, schema: zUserListPage, signal });
};
