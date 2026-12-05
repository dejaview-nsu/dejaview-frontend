import { RouterProvider } from "@effector/router-react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled } from "effector";
import { Provider } from "effector-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Routing } from "@/pages";

import { $$movieRatingIntent } from "@/features/movie-rating";

import { type Transport } from "@/shared/api";
import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { router } from "@/shared/routes";

import { createTestMockStorage, setupApiScope, setupMockApiScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

const setup = async () => {
  const storage = createTestMockStorage();
  const transport = vi.fn<Transport>(createMockTransport({ storage, delays: NO_MOCK_DELAYS }));
  const { scope } = await act(() => setupApiScope({ initialEntry: "/movies/603?from=search", transport }));
  const view = render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Routing />
      </RouterProvider>
    </Provider>,
  );
  const writes = () =>
    transport.mock.calls
      .map(([request]) => request)
      .filter(({ method, path }) => method === "PUT" && path.endsWith("/rating"));

  return { scope, storage, user: userEventSetup(), view, writes };
};

const loginForm = () => within(screen.getByRole("dialog", { name: "Вход в DejaView" }));
const login = async (user: ReturnType<typeof userEventSetup>) => {
  await user.type(loginForm().getByLabelText("Имя пользователя или Email"), "movie_fan_42");
  await user.type(loginForm().getByLabelText("Пароль", { exact: true }), "Password123!");
  await user.click(loginForm().getByRole("button", { name: "Войти" }));
};

afterEach(() => sessionStorage.clear());

describe("rating a film as a guest", () => {
  it("preserves the score after failed login and submits it once after authentication", async () => {
    const { user, storage, scope, writes } = await setup();
    storage.set(MOCK_STORAGE_KEYS.authScenario, "login_invalid_email");
    const score = await screen.findByRole("button", { name: "Оценка 8 из 10" });
    await user.click(score);

    expect(writes()).toHaveLength(0);
    expect(scope.getState($$movieRatingIntent.outputs.$intent)).toEqual({ movieId: "603", score: 8 });

    await login(user);
    await loginForm().findByRole("alert");
    expect(writes()).toHaveLength(0);
    expect(scope.getState($$movieRatingIntent.outputs.$intent)?.score).toBe(8);

    storage.remove(MOCK_STORAGE_KEYS.authScenario);
    const password = loginForm().getByLabelText("Пароль", { exact: true });
    await user.clear(password);
    await user.type(password, "Password123!");
    await user.click(loginForm().getByRole("button", { name: "Войти" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Оценка 8 из 10" })).toHaveAttribute("aria-pressed", "true"),
    );

    expect(writes()).toMatchObject([{ path: "/movies/603/rating", body: { score: 8 } }]);
    expect(scope.getState(router.$query)).toEqual({ from: "search" });
    expect(scope.getState($$movieRatingIntent.outputs.$intent)).toBeNull();
    expect(screen.getByText("Общая оценка: 8,0 · Количество оценок: 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Удалить оценку" }));
    await waitFor(() => expect(score).toHaveAttribute("aria-pressed", "false"));
    expect(await screen.findByText("Нет оценок")).toBeVisible();
  });

  it("discards the pending score when the login dialog is dismissed", async () => {
    const { user, scope, writes } = await setup();
    await user.click(await screen.findByRole("button", { name: "Оценка 6 из 10" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Вход в DejaView" })).not.toBeInTheDocument();
    expect(scope.getState($$movieRatingIntent.outputs.$intent)).toBeNull();
    expect(writes()).toHaveLength(0);
  });

  it("discards the pending score when another movie opens", async () => {
    const { user, scope, writes } = await setup();
    await user.click(await screen.findByRole("button", { name: "Оценка 6 из 10" }));
    await act(() => allSettled(router.navigate, { scope, params: { path: "/movies/157336", query: {} } }));

    expect(scope.getState($$movieRatingIntent.outputs.$intent)).toBeNull();
    expect(writes()).toHaveLength(0);
  });

  it("restores the selected score after returning from registration confirmation", async () => {
    const { user, storage, view } = await setup();
    await user.click(await screen.findByRole("button", { name: "Оценка 9 из 10" }));
    await user.click(loginForm().getByRole("link", { name: "Зарегистрироваться" }));
    await screen.findByRole("heading", { name: "Создать аккаунт" });
    view.unmount();

    const { scope } = await act(() => setupMockApiScope({ initialEntry: "/confirm-email?token=email-token", storage }));
    render(
      <Provider value={scope}>
        <RouterProvider router={router}>
          <Routing />
        </RouterProvider>
      </Provider>,
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Оценка 9 из 10" })).toHaveAttribute("aria-pressed", "true"),
    );
    expect(scope.getState(router.$path)).toBe("/movies/603");
    expect(scope.getState(router.$query)).toEqual({ from: "search" });
    expect(scope.getState($$movieRatingIntent.outputs.$intent)).toBeNull();
  });
});
