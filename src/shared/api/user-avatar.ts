import type { DeleteUserAvatarData, GetUserAvatarData, PutUserAvatarData } from "./generated";

export const USER_AVATAR_PATH: GetUserAvatarData["url"] & PutUserAvatarData["url"] & DeleteUserAvatarData["url"] =
  "/users/me/avatar";
