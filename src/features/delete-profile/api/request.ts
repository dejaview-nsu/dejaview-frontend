import { callApi, zNoContent } from "@/shared/api";

export const deleteProfile = () =>
  callApi({ method: "DELETE", path: "/users/me", schema: zNoContent, onUnauthorized: "guest" });
