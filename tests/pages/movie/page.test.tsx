import { RouterProvider } from "@effector/router-react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { allSettled, type Scope } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { $$movie, MoviePage } from "@/pages/movie";

import { BaseLayout } from "@/layouts/base";

import { MovieCard, MovieMatchCard } from "@/entities/movie";
import { $$session } from "@/entities/session";

import { createMockStorage, createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { EMPTY_MOVIE_FIXTURE, MOVIE_FIXTURE, REVIEW_FIXTURES } from "@/shared/api/mocks/movies";
import { router } from "@/shared/routes";

import { jsonResponse } from "../../controlled-transport";
import { setupMockApiScope, setupSessionScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

const renderPage = (scope: Scope) =>
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <BaseLayout>
          <MoviePage />
        </BaseLayout>
      </RouterProvider>
    </Provider>,
  );

describe("movie page", () => {
  it("shows card fields, crew plurals, cast and paginated reviews; guest actions open login on the same route", async () => {
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336" });
    renderPage(scope);

    expect(screen.getByRole("heading", { name: "Интерстеллар", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Interstellar")).toBeInTheDocument();
    expect(screen.getByText("2014")).toBeInTheDocument();
    expect(screen.getByText("12+")).toBeInTheDocument();
    expect(screen.getByText("2 ч 49 мин")).toBeInTheDocument();
    expect(screen.getByText("Страны")).toBeInTheDocument();
    expect(screen.getByText("США, Великобритания")).toBeInTheDocument();
    expect(screen.getByText("Сценаристы")).toBeInTheDocument();
    expect(screen.getByText("Кристофер Нолан, Джонатан Нолан")).toBeInTheDocument();
    expect(screen.getByText("Композитор")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Актёры" })).toBeInTheDocument();
    expect(screen.getByText("Мэттью Макконахи")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Трейлер" })).toHaveTextContent("Трейлер скоро появится");
    expect(screen.getByRole("button", { name: /Сортировать по:/ })).toHaveTextContent("Сначала лучшие");
    expect(screen.getByLabelText("Сумма реакций: 0")).toHaveTextContent("0");
    expect(screen.getByLabelText("Сумма реакций: -5")).toHaveTextContent("-5");

    const reviews = screen.getByRole("region", { name: "Отзывы" });
    expect(within(reviews).getAllByRole("article")).toHaveLength(10);
    const user = userEventSetup();
    await user.click(screen.getByRole("button", { name: "Ещё отзывы" }));
    expect(within(reviews).getAllByRole("article")).toHaveLength(20);
    await user.click(screen.getByRole("button", { name: "Ещё отзывы" }));
    expect(within(reviews).getAllByRole("article")).toHaveLength(23);
    expect(screen.queryByRole("button", { name: "Ещё отзывы" })).toBeNull();

    await user.click(screen.getByRole("button", { name: /Сортировать по:/ }));
    expect(screen.getByRole("option", { name: "Сначала лучшие" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("option", { name: "Самые старые" }));
    expect(within(reviews).getAllByRole("article")).toHaveLength(10);
    expect(within(within(reviews).getAllByRole("article")[0]).getByText("kinoman_1")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Хочу посмотреть" }));
    expect(screen.getByRole("dialog", { name: "Вход в DejaView" })).toBeInTheDocument();
    expect(scope.getState($$session.outputs.$loginDialogPath)).toBe("/movies/157336");
    expect(scope.getState(router.$path)).toBe("/movies/157336");
  });

  it("hides missing data and shows poster and review fallbacks", async () => {
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/1000001" });
    renderPage(scope);

    expect(screen.getByRole("heading", { name: "Фильм без данных" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Нет постера/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Сюжет" })).toHaveTextContent("Описание пока не добавлено");
    expect(screen.queryByRole("heading", { name: "О фильме" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Актёры" })).toBeNull();
    expect(screen.getByText("Нет постера")).toBeInTheDocument();
    expect(screen.getByText("Пока никто не оставил отзыв")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Сортировать по:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ещё отзывы" })).toBeNull();
  });

  it("handles broken poster and actor images, deleted authors and edited untitled reviews", async () => {
    const { scope } = await setupSessionScope({
      initialEntry: "/movies/157336",
      transport: async ({ path }) =>
        jsonResponse(
          200,
          path.includes("/reviews")
            ? {
                reviews: [
                  { ...REVIEW_FIXTURES[0], username: null, title: null, is_edited: true, likes: 2, dislikes: 5 },
                ],
                has_more: false,
              }
            : {
                ...MOVIE_FIXTURE,
                actors: [{ ...MOVIE_FIXTURE.actors[0], photo_url: "https://example.com/missing.jpg" }],
              },
        ),
    });
    renderPage(scope);

    fireEvent.error(screen.getByRole("img", { name: /Постер фильма/ }));
    expect(screen.getByRole("img", { name: /Нет постера/ })).toBeInTheDocument();
    fireEvent.error(screen.getByRole("img", { name: "Мэттью Макконахи" }));
    expect(screen.getByRole("img", { name: "Нет фото: Мэттью Макконахи" })).toBeInTheDocument();
    expect(screen.getByText("Удалённый пользователь")).toBeInTheDocument();
    expect(screen.getByText(/Редактирован/)).toBeInTheDocument();
    expect(screen.getByLabelText("Сумма реакций: -3")).toHaveTextContent("-3");
  });

  it("shows contract errors and retries unavailable data", async () => {
    const storage = createMockStorage(() => null);
    storage.set(MOCK_STORAGE_KEYS.movieScenario, "MOVIE_UNAVAILABLE");
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    renderPage(scope);

    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось загрузить информацию о фильме. Попробуйте позже");
    storage.remove(MOCK_STORAGE_KEYS.movieScenario);
    await userEventSetup().click(screen.getByRole("button", { name: "Повторить" }));
    expect(screen.getByRole("heading", { name: "Интерстеллар" })).toBeInTheDocument();
  });

  it("shows 404 with a return link", async () => {
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/404404" });
    renderPage(scope);

    expect(screen.getByRole("heading", { name: "Фильм не найден" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Перейти к поиску" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("region", { name: "Отзывы" })).toBeNull();
  });

  it("recovers reviews independently and keeps the movie visible", async () => {
    const storage = createMockStorage(() => null);
    storage.set(MOCK_STORAGE_KEYS.reviewScenario, "error");
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    renderPage(scope);

    expect(screen.getByRole("heading", { name: "Интерстеллар" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось загрузить отзывы");
    storage.remove(MOCK_STORAGE_KEYS.reviewScenario);
    await userEventSetup().click(screen.getByRole("button", { name: "Повторить загрузку отзывов" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(screen.getByRole("region", { name: "Отзывы" })).getAllByRole("article")).toHaveLength(10);
  });

  it("updates the card when movieId changes on the same route and ignores query-only updates", async () => {
    const storage = createMockStorage(() => null);
    const transport = vi.fn(createMockTransport({ storage, delays: NO_MOCK_DELAYS }));
    const { scope } = await setupSessionScope({ initialEntry: "/movies/157336", transport });
    renderPage(scope);

    await act(() => allSettled(router.navigate, { scope, params: { path: "/movies/603" } }));
    expect(screen.getByRole("heading", { name: "Матрица" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Интерстеллар" })).toBeNull();
    expect(scope.getState($$movie.outputs.$movie)?.movie_id).toBe(603);

    const requests = transport.mock.calls.length;
    await act(() => allSettled(router.navigate, { scope, params: { path: "/movies/603?source=search" } }));
    expect(transport.mock.calls).toHaveLength(requests);
  });

  it.each([MovieCard, MovieMatchCard])("opens movie details from a search result", async (Card) => {
    const { scope } = await setupMockApiScope();
    render(
      <Provider value={scope}>
        <RouterProvider router={router}>
          <Card movie={MOVIE_FIXTURE} />
        </RouterProvider>
      </Provider>,
    );

    await userEventSetup().click(screen.getByRole("link"));

    expect(scope.getState(router.$path)).toBe("/movies/157336");
    expect(scope.getState($$movie.outputs.$status)).toBe("ready");
  });

  it("enables ratings, lists and review creation for an authenticated viewer without a review", async () => {
    const { scope } = await setupSessionScope({
      initialEntry: "/movies/1",
      authenticated: true,
      transport: async ({ path }) =>
        jsonResponse(
          200,
          path.startsWith("/users/me/movies/")
            ? { want_to_watch: false, watched: false, user_rating: null }
            : path.includes("/reviews")
              ? { reviews: [], has_more: false }
              : EMPTY_MOVIE_FIXTURE,
        ),
    });
    renderPage(scope);

    expect(screen.getByRole("button", { name: "Оценка 8 из 10" })).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Хочу посмотреть" })).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Просмотрено" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Написать отзыв" })).toBeEnabled();
  });

  it.each([
    { name: "Оценка 8 из 10", role: "button" },
    { name: "Хочу посмотреть", role: "checkbox" },
    { name: "Просмотрено", role: "checkbox" },
    { name: "Написать отзыв", role: "button" },
  ])("opens the existing login dialog for the guest action %s and keeps the movie URL", async ({ name, role }) => {
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336?source=search" });
    renderPage(scope);
    const action = screen.getByRole(role, { name });

    expect(action).toBeEnabled();
    await userEventSetup().click(action);

    expect(screen.getByRole("dialog", { name: "Вход в DejaView" })).toBeInTheDocument();
    expect(scope.getState($$session.outputs.$loginDialogPath)).toBe(
      name === "Написать отзыв" ? "/movies/157336?review=new&source=search" : "/movies/157336?source=search",
    );
    expect(scope.getState(router.$path)).toBe("/movies/157336");
  });

  it("returns a directly opened movie to search", async () => {
    const { scope, history } = await setupMockApiScope({ initialEntry: "/movies/157336" });
    renderPage(scope);

    await userEventSetup().click(screen.getByRole("button", { name: "Назад" }));

    expect(history.location.pathname).toBe("/");
    expect(history.index).toBe(0);
  });
});

describe("own movie review", () => {
  it("moves a published review into the shared list and only saves edits after confirmation", async () => {
    const storage = createMockStorage(() => null);
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    renderPage(scope);
    const user = userEventSetup();
    const own = within(screen.getByRole("region", { name: "Ваш отзыв" }));

    await user.click(own.getByRole("button", { name: "Написать отзыв" }));
    const form = within(own.getByRole("form"));
    expect(form.getByRole("button", { name: "Опубликовать" })).toBeDisabled();
    await user.click(form.getByRole("button", { name: /Вердикт/ }));
    await user.click(screen.getByRole("option", { name: "Положительно" }));
    await user.type(form.getByLabelText("Заголовок"), "Моё впечатление");
    fireEvent.change(form.getByRole("textbox", { name: "Текст отзыва" }), {
      target: { value: "Хорошее кино. ".repeat(24) },
    });
    await user.click(form.getByRole("button", { name: "Опубликовать" }));

    expect(screen.queryByRole("region", { name: "Ваш отзыв" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Ваш отзыв" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Написать отзыв" })).toBeNull();

    const reviews = within(screen.getByRole("region", { name: "Отзывы" }));
    const mine = within(reviews.getAllByRole("article")[0]);
    expect(mine.getByText("Моё впечатление")).toBeInTheDocument();
    expect(mine.getByText("Ваш отзыв")).toBeInTheDocument();
    expect(reviews.getAllByText("Моё впечатление")).toHaveLength(1);
    await user.click(mine.getByRole("button", { name: "Редактировать" }));

    const editing = within(screen.getByRole("dialog", { name: "Редактирование отзыва" }));
    expect(screen.queryByRole("region", { name: "Ваш отзыв" })).toBeNull();
    expect(editing.getByRole("button", { name: /Вердикт/ })).toHaveTextContent("Положительно");
    fireEvent.change(editing.getByLabelText("Заголовок"), { target: { value: "После второго просмотра" } });
    await user.click(editing.getByRole("button", { name: "Сохранить изменения" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Нет" }));
    expect(scope.getState($$movie.$$reviews.outputs.$ownReview)?.title).toBe("Моё впечатление");
    await user.click(editing.getByRole("button", { name: "Сохранить изменения" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Да" }));

    const updated = within(reviews.getAllByRole("article")[0]);
    expect(updated.getByText("После второго просмотра")).toBeInTheDocument();
    expect(updated.getByText(/Редактирован/)).toBeInTheDocument();
    expect(updated.getByText("Ваш отзыв")).toBeInTheDocument();
  });

  it.each([
    { name: "alongside other reviews", publicReviews: [REVIEW_FIXTURES[1]] },
    { name: "without other reviews", publicReviews: [] },
  ])("keeps the own review in the shared list $name until confirmed deletion", async ({ publicReviews }) => {
    let ownReview: (typeof REVIEW_FIXTURES)[number] | null = {
      ...REVIEW_FIXTURES[0],
      username: "movie_fan_42",
      title: "Мой отзыв",
      review_id: 501,
    };
    const storage = createMockStorage(() => null);
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    const fallback = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
    const requests: string[] = [];
    const { scope } = await setupSessionScope({
      initialEntry: "/movies/157336",
      authenticated: true,
      transport: async (request) => {
        requests.push(`${request.method} ${request.path}`);
        if (request.path.startsWith("/movies/157336/reviews")) {
          return jsonResponse(200, {
            ...(ownReview ? { own_review: ownReview } : {}),
            reviews: publicReviews,
            has_more: false,
          });
        }
        if (request.method === "DELETE" && request.path === "/reviews/501") {
          ownReview = null;

          return jsonResponse(204, null);
        }
        return fallback(request);
      },
    });
    renderPage(scope);
    const user = userEventSetup();
    const reviews = within(screen.getByRole("region", { name: "Отзывы" }));
    const [mine, ...others] = reviews.getAllByRole("article");
    expect(others).toHaveLength(publicReviews.length);
    expect(screen.queryByRole("region", { name: "Ваш отзыв" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Ваш отзыв" })).toBeNull();
    expect(screen.queryByText("Пока никто не оставил отзыв")).toBeNull();
    expect(within(mine).getByRole("button", { name: /Полезный отзыв, положительных реакций/ })).toBeDisabled();
    expect(within(mine).getByText("Мой отзыв")).toBeInTheDocument();
    expect(within(mine).getByText("Ваш отзыв")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Написать отзыв" })).toBeNull();

    for (const other of others) {
      expect(within(other).queryByText("Ваш отзыв")).toBeNull();
      expect(within(other).queryByRole("button", { name: "Редактировать" })).toBeNull();
      expect(within(other).queryByRole("button", { name: "Удалить" })).toBeNull();
    }

    await user.click(within(mine).getByRole("button", { name: "Редактировать" }));
    const editing = within(screen.getByRole("dialog", { name: "Редактирование отзыва" }));
    fireEvent.change(editing.getByLabelText("Заголовок"), { target: { value: "Несохранённое изменение" } });
    await user.click(editing.getByRole("button", { name: "Закрыть редактирование отзыва" }));
    expect(screen.queryByRole("dialog", { name: "Редактирование отзыва" })).toBeNull();
    expect(reviews.queryByText("Несохранённое изменение")).toBeNull();
    expect(within(reviews.getAllByRole("article")[0]).getByText("Мой отзыв")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Ваш отзыв" })).toBeNull();

    if (publicReviews.length > 0) {
      await user.click(screen.getByRole("button", { name: /Сортировать по:/ }));
      await user.click(screen.getByRole("option", { name: "Самые старые" }));
      expect(within(reviews.getAllByRole("article")[0]).getByText("Мой отзыв")).toBeInTheDocument();
      expect(reviews.getAllByText("Мой отзыв")).toHaveLength(1);
      expect(reviews.getAllByText("Ваш отзыв")).toHaveLength(1);
      expect(reviews.getAllByRole("article")).toHaveLength(publicReviews.length + 1);
      expect(requests.some((request) => request.includes("sort=oldest"))).toBe(true);
    }

    await user.click(reviews.getByRole("button", { name: "Удалить" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Нет" }));
    expect(requests).not.toContain("DELETE /reviews/501");
    await user.click(reviews.getByRole("button", { name: "Удалить" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Да" }));

    const creation = within(await screen.findByRole("region", { name: "Ваш отзыв" }));
    expect(creation.getByRole("button", { name: "Написать отзыв" })).toBeEnabled();
    expect(reviews.queryAllByRole("article")).toHaveLength(publicReviews.length);
    expect(reviews.queryByText("Мой отзыв")).toBeNull();
    expect(reviews.queryByText("Ваш отзыв")).toBeNull();
    expect(requests.filter((request) => request === "DELETE /reviews/501")).toHaveLength(1);
  });
});
