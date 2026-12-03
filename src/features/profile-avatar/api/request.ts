import {
  type DeleteUserAvatarData,
  type PutUserAvatarData,
  sendApiRequest,
  zNoContent,
  zPutUserAvatarResponse,
} from "@/shared/api";

const avatarPath: PutUserAvatarData["url"] & DeleteUserAvatarData["url"] = "/users/me/avatar";

export const uploadAvatar = async (file: File, signal: AbortSignal) => {
  const body = new FormData();
  body.set("file", file);

  const result = await sendApiRequest({
    method: "PUT",
    path: avatarPath,
    body,
    signal,
    onUnauthorized: "guest",
    timeouts: { upload: 60000, response: 15000 },
    schema: zPutUserAvatarResponse,
  });

  return result.avatar_url;
};

export const deleteAvatar = async (signal: AbortSignal) => {
  await sendApiRequest({
    method: "DELETE",
    path: avatarPath,
    signal,
    onUnauthorized: "guest",
    schema: zNoContent,
  });

  return null;
};
