import { RouterProvider } from "@effector/router-react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled, type Scope } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it } from "vitest";

import { MoviePage } from "@/pages/movie";

import { BaseLayout } from "@/layouts/base";

import { $$session } from "@/entities/session";

import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { REVIEW_FIXTURES } from "@/shared/api/mocks/movies";
import { router } from "@/shared/routes";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { createTestMockStorage, setupMockApiScope, setupSessionScope } from "../../session-scope";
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

const card = (username: string) => within(screen.getByText(username).closest("article")!);

const expectReaction = (
  review: ReturnType<typeof card>,
  { likes, dislikes, selected }: { likes: number; dislikes: number; selected: "like" | "dislike" | null },
) => {
  expect(review.getByRole("button", { name: `Полезный отзыв, положительных реакций: ${likes}` })).toHaveAttribute(
    "aria-pressed",
    String(selected === "like"),
  );
  expect(review.getByRole("button", { name: `Неполезный отзыв, отрицательных реакций: ${dislikes}` })).toHaveAttribute(
    "aria-pressed",
    String(selected === "dislike"),
  );

  const score = likes - dislikes;
  const formatted = score > 0 ? `+${score}` : String(score);

  expect(review.getByLabelText(`Сумма реакций: ${formatted}`)).toHaveTextContent(formatted);
};

describe("movie review reactions UI", () => {
  it("keeps loaded reviews, reactions and the draft while saving a film rating", async () => {
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    renderPage(scope);
    const user = userEventSetup();
    const reviews = within(screen.getByRole("region", { name: "Отзывы" }));

    await user.click(screen.getByRole("button", { name: "Ещё отзывы" }));
    expect(reviews.getAllByRole("article")).toHaveLength(20);
    await user.click(card("kinoman_1").getByRole("button", { name: /^Полезный отзыв/ }));
    await user.click(screen.getByRole("button", { name: "Написать отзыв" }));
    await user.type(screen.getByRole("textbox", { name: "Заголовок" }), "Несохранённый отзыв");

    await user.click(screen.getByRole("button", { name: "Оценка 8 из 10" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Оценка 8 из 10" })).toHaveAttribute("aria-pressed", "true"),
    );

    expect(reviews.getAllByRole("article")).toHaveLength(20);
    expect(screen.getByRole("textbox", { name: "Заголовок" })).toHaveValue("Несохранённый отзыв");
    expectReaction(card("kinoman_1"), { likes: 19, dislikes: 18, selected: "like" });
  });

  it("sets, switches and removes a reaction, preserves the card order and restores selection after reload", async () => {
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    const view = renderPage(scope);
    const user = userEventSetup();
    const review = card("kinoman_1");
    const order = within(screen.getByRole("region", { name: "Отзывы" })).getAllByRole("article");

    expectReaction(review, { likes: 18, dislikes: 18, selected: null });

    await user.click(review.getByRole("button", { name: /^Полезный отзыв/ }));
    expectReaction(review, { likes: 19, dislikes: 18, selected: "like" });

    await user.click(review.getByRole("button", { name: /^Неполезный отзыв/ }));
    expectReaction(review, { likes: 18, dislikes: 19, selected: "dislike" });

    await user.click(review.getByRole("button", { name: /^Неполезный отзыв/ }));
    expectReaction(review, { likes: 18, dislikes: 18, selected: null });
    expect(within(screen.getByRole("region", { name: "Отзывы" })).getAllByRole("article")).toEqual(order);

    await user.click(review.getByRole("button", { name: /^Полезный отзыв/ }));
    view.unmount();

    const reloaded = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    renderPage(reloaded.scope);

    expectReaction(card("kinoman_1"), { likes: 19, dislikes: 18, selected: "like" });
  });

  it("disables both reactions on the owner's card while allowing reactions on other reviews", async () => {
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    storage.set(
      MOCK_STORAGE_KEYS.authoredReviews,
      JSON.stringify([
        {
          movieId: 157336,
          review: { ...REVIEW_FIXTURES[0], review_id: 501, username: "movie_fan_42" },
        },
      ]),
    );
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336", storage });
    renderPage(scope);
    const mine = within(screen.getByText("Ваш отзыв").closest("article")!);

    expect(mine.getByRole("button", { name: /^Полезный отзыв/ })).toBeDisabled();
    expect(mine.getByRole("button", { name: /^Неполезный отзыв/ })).toBeDisabled();
    expect(card("kinoman_1").getByRole("button", { name: /^Полезный отзыв/ })).toBeEnabled();
    expect(card("kinoman_1").getByRole("button", { name: /^Неполезный отзыв/ })).toBeEnabled();
  });

  it("opens login for a guest reaction and preserves the movie address without selecting it", async () => {
    const { scope } = await setupMockApiScope({ initialEntry: "/movies/157336?from=search" });
    renderPage(scope);
    const review = card("kinoman_1");

    await userEventSetup().click(review.getByRole("button", { name: /^Неполезный отзыв/ }));

    expect(screen.getByRole("dialog", { name: "Вход в DejaView" })).toBeInTheDocument();
    expect(scope.getState($$session.outputs.$loginDialogPath)).toBe("/movies/157336?from=search");
    expect(scope.getState(router.$path)).toBe("/movies/157336");
    expect(scope.getState(router.$query)).toEqual({ from: "search" });
    await userEventSetup().click(screen.getByRole("button", { name: "Закрыть окно входа" }));
    expectReaction(review, { likes: 18, dislikes: 18, selected: null });
  });

  it("locks only the pending card, announces a failure and allows retry through the same reaction button", async () => {
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
    const fallback = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
    const controlled = createControlledTransport();
    const { scope } = await setupSessionScope({
      initialEntry: "/movies/157336",
      authenticated: true,
      transport: (request) => (request.path.endsWith("/reaction") ? controlled.transport(request) : fallback(request)),
    });
    renderPage(scope);
    const user = userEventSetup();
    const review = card("kinoman_1");
    const other = card("kinoman_2");

    await user.click(review.getByRole("button", { name: /^Полезный отзыв/ }));
    await controlled.waitForCalls(1);

    expect(review.getByRole("button", { name: /^Полезный отзыв/ })).toBeDisabled();
    expect(review.getByRole("button", { name: /^Неполезный отзыв/ })).toBeDisabled();
    expect(other.getByRole("button", { name: /^Полезный отзыв/ })).toBeEnabled();
    expect(other.getByRole("button", { name: /^Неполезный отзыв/ })).toBeEnabled();
    expectReaction(review, { likes: 18, dislikes: 18, selected: null });

    await act(async () => {
      controlled.current().resolve(jsonResponse(502, "Bad gateway"));
      await allSettled(scope);
    });

    expect(review.getByRole("alert")).toHaveTextContent("Не удалось сохранить реакцию. Попробуйте ещё раз");
    expect(review.getByRole("button", { name: /^Полезный отзыв/ })).toHaveAttribute(
      "aria-describedby",
      review.getByRole("alert").id,
    );
    expect(review.getByRole("button", { name: /^Полезный отзыв/ })).toBeEnabled();
    expect(other.queryByRole("alert")).toBeNull();
    expectReaction(review, { likes: 18, dislikes: 18, selected: null });

    await user.click(review.getByRole("button", { name: /^Полезный отзыв/ }));
    await controlled.waitForCalls(2);
    expect(review.queryByRole("alert")).toBeNull();
    expect(review.getByRole("button", { name: /^Полезный отзыв/ })).toBeDisabled();

    await act(async () => {
      controlled.current().resolve(jsonResponse(204, null));
      await allSettled(scope);
    });

    expectReaction(review, { likes: 19, dislikes: 18, selected: "like" });
    expect(review.getByRole("button", { name: /^Полезный отзыв/ })).toBeEnabled();
    expect(other.getByRole("button", { name: /^Полезный отзыв/ })).toBeEnabled();
  });
});
