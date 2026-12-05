import { API_BASE_URL, USER_AVATAR_PATH } from "@/shared/api";

const parseUrl = (value: string, base?: string) => {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
};

export const getAvatarUrl = (value: string | null, revision: number): string | null => {
  if (!value) return value;

  const pageOrigin = window.location.origin;
  const url = parseUrl(value, pageOrigin);
  if (!url || !["http:", "https:"].includes(url.protocol)) return value;

  const api = parseUrl(`${API_BASE_URL}${USER_AVATAR_PATH}`, pageOrigin);
  if (!api) return value;

  const proxyTarget = import.meta.env.VITE_API_PROXY_TARGET;
  const proxyOrigin = api.origin === pageOrigin && proxyTarget ? parseUrl(proxyTarget)?.origin : undefined;

  // The backend can advertise its own origin even when the browser accesses it through Vite.
  if (
    url.pathname !== api.pathname ||
    (url.origin !== api.origin && url.origin !== proxyOrigin) ||
    url.username ||
    url.password
  ) {
    return value;
  }

  if (revision > 0) {
    url.searchParams.set("v", `${url.searchParams.get("v") ?? ""}.${revision}`);
  }

  return `${API_BASE_URL}${USER_AVATAR_PATH}${url.search}${url.hash}`;
};
