import { RouterProvider } from "@effector/router-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled } from "effector";
import { Provider } from "effector-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Routing } from "@/pages";

import { $$profileAvatar } from "@/features/profile-avatar";

import { $$session } from "@/entities/session";

import { type Transport, type TransportResponse } from "@/shared/api";
import { createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";
import { router, routes } from "@/shared/routes";

import { createTestMockStorage, sessionInfo, setupApiScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], "avatar.png", {
  type: "image/png",
});
const profileImg = () => screen.getByRole("img", { name: "Фото профиля movie_fan_42" });
const menu = () => screen.getByRole("button", { name: "Меню пользователя movie_fan_42" });

const setup = async (
  intercept?: (request: Parameters<Transport>[0], next: Transport) => Promise<TransportResponse>,
) => {
  const storage = createTestMockStorage();
  storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
  const mock = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const writes: Parameters<Transport>[0][] = [];
  const transport: Transport = (request) => {
    if (request.path !== "/users/me/avatar") return mock(request);

    writes.push(request);
    return intercept?.(request, mock) ?? mock(request);
  };
  const { scope } = await act(() => setupApiScope({ initialEntry: "/profile", transport }));
  const { container } = render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Routing />
      </RouterProvider>
    </Provider>,
  );
  await screen.findByRole("heading", { name: "movie_fan_42", level: 1 });
  const select = (file: File) =>
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [file] } });

  return { scope, storage, writes, select, user: userEventSetup() };
};

const decodeAs = (width: number, height: number) =>
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width, height, close: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("profile avatar", () => {
  it("uses the picker without a photo and uploads the same square file again after a failure", async () => {
    decodeAs(300, 300);
    const { user, storage, select, writes } = await setup();
    const change = screen.getByRole("button", { name: "Изменить фото" });
    const picker = vi.spyOn(HTMLInputElement.prototype, "click");
    const avatar = change.parentElement!;

    expect(avatar.querySelector("svg.lucide-user")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Удалить фото" })).not.toBeInTheDocument();
    await user.hover(change);
    expect(avatar).toHaveAttribute("data-hovered", "true");
    await user.click(change);
    expect(picker).toHaveBeenCalledOnce();

    storage.set(MOCK_STORAGE_KEYS.avatarScenario, "error");
    select(png);
    expect(await screen.findByRole("alert")).toHaveTextContent("Произошла ошибка");
    expect(avatar.querySelector("svg.lucide-user")).toBeInTheDocument();

    storage.remove(MOCK_STORAGE_KEYS.avatarScenario);
    select(png);
    await waitFor(() => expect(profileImg()).toBeInTheDocument());
    const src = profileImg().getAttribute("src");
    expect(menu().querySelector("img")).toHaveAttribute("src", src);
    expect(writes.map(({ method }) => method)).toEqual(["PUT", "PUT"]);
    expect((writes[1].body as FormData).get("file")).toBe(png);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    storage.set(MOCK_STORAGE_KEYS.avatarScenario, "error");
    await user.click(screen.getByRole("button", { name: "Удалить фото" }));
    await screen.findByRole("alert");
    expect(profileImg()).toHaveAttribute("src", src);
    expect(menu().querySelector("img")).toHaveAttribute("src", src);

    storage.remove(MOCK_STORAGE_KEYS.avatarScenario);
    await user.click(screen.getByRole("button", { name: "Удалить фото" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Удалить фото" })).not.toBeInTheDocument());
    expect(menu().querySelector("img")).toBeNull();
    expect(picker).toHaveBeenCalledOnce();
    expect(writes.map(({ method }) => method)).toEqual(["PUT", "PUT", "DELETE", "DELETE"]);
  });

  it("does not send an invalid file or a cancelled crop", async () => {
    decodeAs(500, 300);
    class PreviewURL extends URL {
      static createObjectURL = vi.fn(() => "blob:avatar");
      static revokeObjectURL = vi.fn();
    }

    vi.stubGlobal("URL", PreviewURL);
    const { user, select, writes } = await setup();

    select(new File(["wrong"], "disguised.png", { type: "image/png" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Неподдерживаемый формат файла.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    select(png);
    const crop = within(await screen.findByRole("dialog", { name: "Обрезка фото" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(crop.getByRole("img", { name: "Исходная фотография" })).toHaveAttribute("src", "blob:avatar");

    await user.click(crop.getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:avatar");
    expect(writes).toEqual([]);
  });

  it("removes the uploaded photo from the session, profile and header", async () => {
    decodeAs(300, 300);
    const { scope, select, user, writes } = await setup();

    select(png);
    await waitFor(() => expect(profileImg()).toBeInTheDocument());
    expect(menu().querySelector("img")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Удалить фото" }));
    await waitFor(() => expect(menu().querySelector("img")).toBeNull());

    expect(screen.queryByRole("img", { name: "Фото профиля movie_fan_42" })).not.toBeInTheDocument();
    expect(scope.getState($$session.outputs.$user)?.avatar_url).toBeNull();
    expect(writes.map(({ method }) => method)).toEqual(["PUT", "DELETE"]);
  });

  it("uses a fresh image when the server returns the same link after each write", async () => {
    decodeAs(300, 300);
    const avatarUrl = "https://example.com/users/me/avatar?v=1";
    const { select, writes } = await setup(async () => ({
      status: 200,
      bodyText: JSON.stringify({ avatar_url: avatarUrl }),
      getHeader: () => null,
    }));

    select(png);
    await waitFor(() => expect(profileImg()).toBeInTheDocument());
    const first = profileImg().getAttribute("src");

    select(png);
    await waitFor(() => expect(profileImg()).not.toHaveAttribute("src", first));
    expect(writes).toHaveLength(2);
    expect(menu().querySelector("img")).toHaveAttribute("src", profileImg().getAttribute("src"));
  });

  it("keeps a write through navigation, blocks duplicates and discards a late result on account change", async () => {
    decodeAs(300, 300);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { scope, select, writes } = await setup(async () => {
      await gate;
      return {
        status: 200,
        bodyText: JSON.stringify({ avatar_url: "https://example.com/old-account.png" }),
        getHeader: () => null,
      };
    });

    select(png);
    await waitFor(() => expect(writes).toHaveLength(1));
    const originalSignal = writes[0].signal;
    expect(screen.getByRole("button", { name: "Изменить фото" })).toBeDisabled();
    await act(async () => {
      void allSettled($$profileAvatar.inputs.fileSelected, { scope, params: png });
      void allSettled(routes.home.open, { scope, params: {} });
    });
    expect(writes).toHaveLength(1);
    expect(originalSignal?.aborted).toBe(false);

    await act(async () => {
      const session = scope.getState($$session.outputs.$user)!;
      void allSettled($$session.inputs.sessionCreated, {
        scope,
        params: { ...sessionInfo, user: { ...session, username: "another_user", avatar_url: null } },
      });
    });
    expect(originalSignal?.aborted).toBe(true);

    await act(async () => release());
    expect(scope.getState($$session.outputs.$avatarUrl)).toBeNull();
    expect(screen.getByRole("button", { name: "Меню пользователя another_user" }).querySelector("img")).toBeNull();
  });
});
