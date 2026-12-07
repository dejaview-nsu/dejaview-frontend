import { afterEach, describe, expect, it, vi } from "vitest";

import { getAvatarUrl } from "@/entities/session/lib/avatar-url";

const config = vi.hoisted(() => ({ apiBaseUrl: "/api/v1" }));

vi.mock("@/shared/api/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/config")>();

  return {
    ...actual,
    get API_BASE_URL() {
      return config.apiBaseUrl;
    },
  };
});

afterEach(() => {
  config.apiBaseUrl = "/api/v1";
  vi.unstubAllEnvs();
});

describe("session avatar URL", () => {
  it("uses the configured relative API base for a same-origin avatar after deployment", () => {
    config.apiBaseUrl = "/backend/v2";
    const path = "/backend/v2/users/me/avatar?v=1&variant=a%20b";

    expect(getAvatarUrl(`${window.location.origin}${path}`, 0)).toBe(path);
    expect(getAvatarUrl(path, 0)).toBe(path);
  });

  it("uses an explicitly configured API origin and retains the version refresh", () => {
    config.apiBaseUrl = "https://api.example.test/api/v1";
    const url = `${config.apiBaseUrl}/users/me/avatar?v=1&variant=small`;

    expect(getAvatarUrl(url, 0)).toBe(url);
    expect(getAvatarUrl(url, 2)).toBe(url.replace("v=1", "v=1.2"));
  });

  it("keeps other origins, other API paths and local image data intact", () => {
    vi.stubEnv("VITE_API_PROXY_TARGET", "https://api.example.test");
    const untouched = [
      "https://cdn.example.test/api/v1/users/me/avatar?v=1",
      "https://api.example.test/api/v1/users/me/avatar/preview?v=1",
      "https://api.example.test/images/poster.png?v=1",
      "https://api.example.test/api/v1/users/me?v=1",
      "data:image/png;base64,abc",
      "blob:avatar",
      "https://[invalid",
    ];

    for (const url of untouched) {
      expect(getAvatarUrl(url, 2)).toBe(url);
    }

    expect(getAvatarUrl(null, 2)).toBeNull();
  });
});
