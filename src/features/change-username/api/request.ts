import { callApi, type ChangeUsernameData, zChangeUsernameBody, zChangeUsernameResponse } from "@/shared/api";

const path: ChangeUsernameData["url"] = "/users/me/username";

export const changeUsername = (username: string) => {
  const body: ChangeUsernameData["body"] = zChangeUsernameBody.parse({ username });

  return callApi({ method: "PUT", path, body, schema: zChangeUsernameResponse, onUnauthorized: "guest" });
};
