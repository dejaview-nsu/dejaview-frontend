import { RouterProvider } from "@effector/router-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it } from "vitest";

import { Routing } from "@/pages";

import { $$session } from "@/entities/session";

import { type Transport, type TransportRequest, type TransportResponse } from "@/shared/api";
import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { router, routes } from "@/shared/routes";

import { createTestMockStorage, sessionInfo, setupApiScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

const current = "kinoman_1";
const dialog = () => within(screen.getByRole("dialog", { name: "Изменить имя" }));
const input = () => dialog().getByRole("textbox", { name: "Новое имя пользователя" });
const save = () => dialog().getByRole("button", { name: "Сохранить" });
const fill = (value: string) => fireEvent.change(input(), { target: { value } });

const setup = async (intercept?: (request: TransportRequest, mock: Transport) => Promise<TransportResponse>) => {
  const storage = createTestMockStorage();
  storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
  storage.set(MOCK_STORAGE_KEYS.sessionUser, current);
  const mock = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const writes: TransportRequest[] = [];
  const transport: Transport = (request) => {
    if (request.path !== "/users/me/username") return mock(request);

    writes.push(request);
    return intercept?.(request, mock) ?? mock(request);
  };
  const { scope } = await act(() => setupApiScope({ initialEntry: "/profile", transport }));
  render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Routing />
      </RouterProvider>
    </Provider>,
  );
  const user = userEventSetup();
  const edit = await screen.findByRole("button", { name: "Изменить имя" });
  await user.click(edit);

  return { scope, user, storage, writes, edit };
};

describe("change profile username", () => {
  it("opens on the input and resets unsaved values and errors on cancel, Escape and close", async () => {
    const { user, writes, edit } = await setup();
    expect(input()).toHaveFocus();
    expect(input()).toHaveValue("");
    expect(save()).toBeDisabled();
    fill("анна");
    expect(dialog().getByText(/может содержать только латинские буквы/)).toBeInTheDocument();

    await user.click(dialog().getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(edit).toHaveFocus());
    expect(writes).toEqual([]);

    await user.click(edit);
    expect(input()).toHaveValue("");
    expect(dialog().queryByText(/может содержать только латинские буквы/)).not.toBeInTheDocument();
    fill("unsaved_name");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(edit);
    expect(input()).toHaveValue("");
    await user.click(dialog().getByRole("button", { name: "Закрыть окно изменения имени" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  it("uses the registration rules and rejects the exact current username", async () => {
    const { writes } = await setup();

    for (const name of ["ab", "a".repeat(31), "Иван", "a b", "a-b", current, ""]) {
      fill(name);
      expect(save(), name).toBeDisabled();
    }

    for (const name of ["Ab_", "a".repeat(30), "aZ9__", "123", "KINOMAN_1"]) {
      fill(name);
      expect(save(), name).toBeEnabled();
    }

    expect(writes).toEqual([]);
  });

  it("prevents a second attempt for a known taken name, including another letter case", async () => {
    const { user, writes, edit } = await setup();
    fill("KINOMAN_2");
    await user.click(save());

    expect(await dialog().findByText("Это имя пользователя уже занято")).toBeInTheDocument();
    expect(input()).toHaveValue("KINOMAN_2");
    expect(save()).toBeDisabled();
    fill("kinoman_2");
    expect(save()).toBeDisabled();
    fill("untaken_name");
    expect(save()).toBeEnabled();
    await user.click(dialog().getByRole("button", { name: "Отмена" }));
    expect(screen.getByRole("heading", { name: current, level: 1 })).toBeInTheDocument();

    await user.click(edit);
    expect(input()).toHaveValue("");
    expect(dialog().queryByText("Это имя пользователя уже занято")).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });

  it.each([
    ["error", "Произошла ошибка. Попробуйте позже"],
    ["network", "Не удалось связаться с сервером"],
  ])("keeps the form open after %s and retries with the same value", async (scenario, message) => {
    const { scope, storage, user, writes } = await setup();
    storage.set(MOCK_STORAGE_KEYS.usernameScenario, scenario);
    fill("new_name");
    await user.click(save());

    expect(await dialog().findByRole("alert")).toHaveTextContent(message);
    expect(input()).toHaveValue("new_name");
    expect(scope.getState($$session.outputs.$user)?.username).toBe(current);
    expect(save()).toBeEnabled();

    storage.remove(MOCK_STORAGE_KEYS.usernameScenario);
    await user.click(input());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "new_name", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Меню пользователя new_name" })).toBeInTheDocument();
    expect(scope.getState($$session.outputs.$user)?.username).toBe("new_name");
    expect(writes.map(({ method, body }) => ({ method, body }))).toEqual([
      { method: "PUT", body: { username: "new_name" } },
      { method: "PUT", body: { username: "new_name" } },
    ]);

    await act(() => allSettled($$session.inputs.sessionCheckRequested, { scope }));
    expect(scope.getState($$session.outputs.$user)?.username).toBe("new_name");
  });

  it("deduplicates an in-flight save and refreshes the actual review authors after leaving the profile", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { scope, user, writes } = await setup(async (request, mock) => {
      await gate;
      return mock(request);
    });

    fill("renamed_author");
    await user.click(save());
    expect(save()).toBeDisabled();
    expect(input()).toHaveAttribute("readonly");
    fireEvent.submit(input().closest("form")!);
    expect(writes).toHaveLength(1);

    await act(async () => {
      void allSettled(routes.movie.open, { scope, params: { params: { movieId: "157336" } } });
    });
    const reviews = within(await screen.findByRole("region", { name: "Отзывы" }));
    expect(await reviews.findByText("kinoman_1")).toBeInTheDocument();
    expect(reviews.getByText("kinoman_2")).toBeInTheDocument();

    await act(async () => release());
    expect(await reviews.findByText("renamed_author")).toBeInTheDocument();
    expect(reviews.getByText("kinoman_2")).toBeInTheDocument();
    expect(reviews.queryByText("kinoman_1")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Меню пользователя renamed_author" })).toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });

  it.each([204, 401])("ignores an old %i reply after the session is replaced", async (status) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { scope, user, writes } = await setup(async () => {
      await gate;
      return {
        status,
        bodyText: status === 401 ? JSON.stringify({ code: "SESSION_REQUIRED", message: "Войдите", field: null }) : "",
        getHeader: () => null,
      };
    });
    fill("old_session_edit");
    await user.click(save());
    await waitFor(() => expect(writes).toHaveLength(1));

    await act(async () => {
      void allSettled($$session.inputs.sessionCreated, {
        scope,
        params: { ...sessionInfo, user: { ...sessionInfo.user, username: "second_user" } },
      });
    });
    expect(writes[0].signal?.aborted).toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await act(async () => release());
    expect(screen.getByRole("heading", { name: "second_user", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(scope.getState($$session.outputs.$user)?.username).toBe("second_user");
  });

  it("aborts a pending write on sign-out and discards a late success", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { scope, user, writes } = await setup(async () => {
      await gate;
      return { status: 204, bodyText: "", getHeader: () => null };
    });

    fill("old_session_edit");
    await user.click(save());
    await waitFor(() => expect(writes).toHaveLength(1));

    await act(async () => {
      void allSettled($$session.inputs.signedOut, { scope });
    });
    await waitFor(() => expect(scope.getState(router.$path)).toBe("/"));
    expect(writes[0].signal?.aborted).toBe(true);

    await act(async () => release());
    expect(scope.getState($$session.outputs.$user)).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
