import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "@/app/application";

import { appStarted } from "@/shared/config/init";

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe("initial session", () => {
  it("opens login for a guest profile visit with the actual mock transport and all page models", async () => {
    vi.stubEnv("VITE_API_MOCKS", "true");
    window.history.replaceState(null, "", "/profile");
    localStorage.clear();

    appStarted();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Вход в DejaView" })).toBeVisible();
    expect(window.location.pathname).toBe("/login");
    expect(new URLSearchParams(window.location.search).get("redirect")).toBe("/profile");
  });
});
