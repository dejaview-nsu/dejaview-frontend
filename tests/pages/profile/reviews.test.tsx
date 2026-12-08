import { RouterProvider } from "@effector/router-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { invoke } from "@withease/factories";
import { allSettled, fork, scopeBind } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it } from "vitest";

import { Routing } from "@/pages";
import { createProfileReviewsFactory } from "@/pages/profile/model/list";

import { transportFx } from "@/shared/api";
import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { router } from "@/shared/routes";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { createTestMockStorage, setupApiScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

const body = "🎬".repeat(300);

const openReviews = async () => {
  const storage = createTestMockStorage();
  storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
  const transport = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const response = await transport({
    method: "POST",
    path: "/movies/157336/reviews",
    body: { title: "Мой заголовок", body, verdict: "positive" },
    timeouts: { response: 1000 },
  });
  expect(response.status).toBe(201);

  const { scope } = await act(() => setupApiScope({ initialEntry: "/profile?tab=reviews", transport }));
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Routing />
      </RouterProvider>
    </Provider>,
  );
  return userEventSetup();
};

describe("my reviews", () => {
  it("shows a linked film, publication date, verdict and text; edits or deletes from the profile after confirmation", async () => {
    const user = await openReviews();
    const card = within(await screen.findByRole("article"));
    expect(card.getByRole("link", { name: "Интерстеллар" })).toHaveAttribute("href", "/movies/157336");
    expect(card.getByText(/^\d{2}\.\d{2}\.\d{4}$/)).toBeInTheDocument();
    expect(card.getByText("Положительно")).toBeInTheDocument();
    expect(card.getByText(body)).toBeVisible();
    const reactions = within(card.getByLabelText("Реакции на отзыв"));
    expect(reactions.getByText("Положительных реакций").parentElement?.nextElementSibling).toHaveTextContent("0");
    expect(reactions.getByText("Отрицательных реакций").parentElement?.nextElementSibling).toHaveTextContent("0");
    expect(reactions.queryAllByRole("button")).toHaveLength(0);

    await user.click(card.getByRole("button", { name: "Редактировать" }));
    const editing = within(screen.getByRole("dialog", { name: "Редактирование отзыва" }));
    const title = editing.getByLabelText("Заголовок");
    expect(title).toHaveValue("Мой заголовок");
    fireEvent.change(title, { target: { value: "Исправленный заголовок" } });
    await user.click(editing.getByRole("button", { name: "Сохранить изменения" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Да" }));
    expect(await screen.findByRole("heading", { name: "Исправленный заголовок" })).toBeVisible();
    expect(screen.getByText(/Редактирован/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Удалить" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Нет" }));
    expect(screen.getByRole("heading", { name: "Исправленный заголовок" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Удалить" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Да" }));
    expect(await screen.findByRole("heading", { name: "Список пуст" })).toBeVisible();
    await waitFor(() => expect(screen.getByText("Отзывов").parentElement?.querySelector("dd")).toHaveTextContent("0"));
  });

  it("discards unsaved edits when the modal is closed and reopens the saved review", async () => {
    const user = await openReviews();
    const card = within(await screen.findByRole("article"));

    await user.click(card.getByRole("button", { name: "Редактировать" }));
    const editing = within(screen.getByRole("dialog", { name: "Редактирование отзыва" }));
    fireEvent.change(editing.getByLabelText("Заголовок"), { target: { value: "Несохранённый заголовок" } });
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Редактирование отзыва" })).toBeNull();
    expect(card.getByRole("heading", { name: "Мой заголовок" })).toBeVisible();
    await user.click(card.getByRole("button", { name: "Редактировать" }));
    expect(
      within(screen.getByRole("dialog", { name: "Редактирование отзыва" })).getByLabelText("Заголовок"),
    ).toHaveValue("Мой заголовок");
  });

  it("keeps the query and sorting when switching tabs, and restores the list when search is cleared", async () => {
    const user = await openReviews();
    await screen.findByRole("article");
    await user.click(screen.getByRole("button", { name: /^Название, А-Я/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Поиск по названию" }), {
      target: { value: "нет такого фильма" },
    });
    await user.click(screen.getByRole("button", { name: "Найти" }));
    expect(await screen.findByRole("heading", { name: "Ничего не найдено" })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Мои оценки" }));
    await user.click(screen.getByRole("tab", { name: "Мои отзывы" }));
    expect(screen.getByRole("textbox", { name: "Поиск по названию" })).toHaveValue("нет такого фильма");
    expect(screen.getByRole("button", { name: /^Название, А-Я/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Очистить поле поиска" }));
    expect(await screen.findByRole("heading", { name: "Интерстеллар" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Поиск по названию" })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Очистить поле поиска" })).not.toBeInTheDocument();
  });

  it("cancels the older request on sorting and on close, and ignores stale results after reopening", async () => {
    const $$model = invoke(createProfileReviewsFactory);
    const transport = createControlledTransport({ ignoreAbort: true });
    const scope = fork({ handlers: [[transportFx, transport.transport]] });
    const query = { list: "reviews" as const, page: 1, sort: "newest" as const, q: "" };
    const open = scopeBind($$model.inputs.opened, { scope });
    const sort = scopeBind($$model.inputs.sortSelected, { scope });
    const close = scopeBind($$model.inputs.closed, { scope });
    open(query);
    await transport.waitForCalls(1);
    sort("oldest");
    await transport.waitForCalls(2);
    expect(transport.calls[0].request.signal?.aborted).toBe(true);
    close();
    open(query);
    await transport.waitForCalls(3);
    expect(transport.calls[1].request.signal?.aborted).toBe(true);
    transport.calls[2].resolve(jsonResponse(200, { items: [], total: 49 }));
    transport.calls[1].resolve(jsonResponse(200, { items: [], total: 101 }));
    transport.calls[0].resolve(jsonResponse(503, "unavailable"));
    await allSettled(scope);
    expect(scope.getState($$model.outputs.$pageCount)).toBe(3);
    expect(scope.getState($$model.outputs.$status)).toBe("ready");
    expect(scope.getState($$model.outputs.$query)).toEqual(query);
    const next = allSettled($$model.inputs.pageSelected, { scope, params: 3 });
    await transport.waitForCalls(4);
    expect(transport.current().request.path).toBe("/users/me/reviews?sort=newest&page=3");
    transport.current().resolve(jsonResponse(200, { items: [], total: 0 }));
    await next;
    expect(scope.getState($$model.outputs.$query)?.page).toBe(1);
  });
});
