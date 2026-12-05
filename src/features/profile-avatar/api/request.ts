import { sendApiRequest, USER_AVATAR_PATH, zNoContent, zPutUserAvatarResponse } from "@/shared/api";

export const uploadAvatar = async (file: File, signal: AbortSignal) => {
  const body = new FormData();
  body.set("file", file);

  const result = await sendApiRequest({
    method: "PUT",
    path: USER_AVATAR_PATH,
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
    path: USER_AVATAR_PATH,
    signal,
    onUnauthorized: "guest",
    schema: zNoContent,
  });

  return null;
};
