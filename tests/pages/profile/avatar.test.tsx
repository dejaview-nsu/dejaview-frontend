import { RouterProvider } from "@effector/router-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled } from "effector";
import { Provider } from "effector-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const avatarPath = "/api/v1/users/me/avatar?v=version%2B1&other=keep";
const backendOrigin = "https://api.example.test";
const absoluteAvatar = `${backendOrigin}${avatarPath}`;

const setup = async (
  intercept?: (request: Parameters<Transport>[0], next: Transport) => Promise<TransportResponse>,
  storage = createTestMockStorage(),
) => {
  storage.set(MOCK_STORAGE_KEYS.session, "authenticated");
  const mock = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const writes: Parameters<Transport>[0][] = [];
  const transport: Transport = (request) => {
    if (request.path !== "/users/me/avatar") return mock(request);

    writes.push(request);
    return intercept?.(request, mock) ?? mock(request);
  };
  const { scope } = await act(() => setupApiScope({ initialEntry: "/profile", transport }));
  const { container, unmount } = render(
    <Provider value={scope}>
      <RouterProvider router={router}>
        <Routing />
      </RouterProvider>
    </Provider>,
  );
  await screen.findByRole("heading", { name: "movie_fan_42", level: 1 });
  const select = (file: File) =>
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [file] } });

  return { scope, storage, writes, select, unmount, user: userEventSetup() };
};

const decodeAs = (width: number, height: number) =>
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width, height, close: vi.fn() }));

const findCrop = async () => within(await screen.findByRole("dialog", { name: "Обрезка фото" }));

beforeEach(() => {
  class PreviewURL extends URL {
    static createObjectURL = vi.fn(() => "blob:avatar");
    static revokeObjectURL = vi.fn();
  }

  vi.stubGlobal("URL", PreviewURL);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("profile avatar", () => {
  it("keeps the photo across a username change and clears it when the renamed profile is deleted", async () => {
    decodeAs(300, 300);
    const { scope, select, storage, user, writes } = await setup();
    const upload = async (file: File) => {
      select(file);
      await user.click((await findCrop()).getByRole("button", { name: "Сохранить" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Обрезка фото" })).not.toBeInTheDocument());
    };

    await upload(png);
    const original = profileImg().getAttribute("src");

    await user.click(screen.getByRole("button", { name: "Изменить имя" }));
    const editor = within(await screen.findByRole("dialog", { name: "Изменить имя" }));
    fireEvent.change(editor.getByRole("textbox", { name: "Новое имя пользователя" }), {
      target: { value: "renamed_viewer" },
    });
    await user.click(editor.getByRole("button", { name: "Сохранить" }));
    await screen.findByRole("heading", { name: "renamed_viewer", level: 1 });

    const renamedAvatar = () => screen.getByRole("img", { name: "Фото профиля renamed_viewer" });
    const renamedMenu = () => screen.getByRole("button", { name: "Меню пользователя renamed_viewer" });
    await act(() => allSettled($$session.inputs.sessionCheckRequested, { scope }));
    expect(renamedAvatar()).toHaveAttribute("src", original);
    expect(renamedMenu().querySelector("img")).toHaveAttribute("src", original);

    const replacement = new File([png, new Uint8Array([2])], "replacement.png", { type: "image/png" });
    await upload(replacement);
    expect((writes.at(-1)?.body as FormData).get("file")).toBe(replacement);
    expect(renamedAvatar()).not.toHaveAttribute("src", original);
    expect(renamedMenu().querySelector("img")).toHaveAttribute("src", renamedAvatar().getAttribute("src"));

    await user.click(screen.getByRole("button", { name: "Удалить профиль" }));
    const confirmation = within(await screen.findByRole("alertdialog", { name: "Удаление профиля" }));
    await user.click(confirmation.getByRole("button", { name: "Да, удалить" }));

    await waitFor(() => expect(scope.getState($$session.outputs.$user)).toBeNull());
    expect(scope.getState($$session.outputs.$avatarUrl)).toBeNull();
    expect(storage.get(`${MOCK_STORAGE_KEYS.sessionAvatar}:movie_fan_42`)).toBeNull();
    expect(screen.queryByRole("button", { name: "Меню пользователя renamed_viewer" })).not.toBeInTheDocument();
  });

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
    const crop = await findCrop();
    expect(writes).toEqual([]);
    await user.click(crop.getByRole("button", { name: "Сохранить" }));
    expect(await crop.findByRole("alert")).toHaveTextContent("Произошла ошибка");
    expect(avatar.querySelector("svg.lucide-user")).toBeInTheDocument();

    await user.click(crop.getByRole("button", { name: "Отмена" }));
    storage.remove(MOCK_STORAGE_KEYS.avatarScenario);
    select(png);
    expect(writes).toHaveLength(1);
    await user.click((await findCrop()).getByRole("button", { name: "Сохранить" }));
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

  it("does not open the crop dialog or send a request for an invalid file", async () => {
    const { select, writes } = await setup();

    select(new File(["wrong"], "disguised.png", { type: "image/png" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Неподдерживаемый формат файла.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  it.each([
    [300, 300],
    [500, 300],
    [300, 500],
  ])("opens and cancels cropping a %i×%i photo without sending a request", async (width, height) => {
    decodeAs(width, height);
    const { user, select, writes } = await setup();

    select(png);
    const crop = await findCrop();
    const preview = crop.getByRole("img", { name: "Исходная фотография" });
    expect(preview).toHaveAttribute("src", "blob:avatar");
    expect(preview).toHaveAttribute("width", String(width));
    expect(preview).toHaveAttribute("height", String(height));
    expect(writes).toEqual([]);

    await user.click(crop.getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:avatar");
    expect(menu().querySelector("img")).toBeNull();
    expect(writes).toEqual([]);
  });

  it("resizes and moves a square crop with the keyboard before uploading the selected pixels", async () => {
    decodeAs(300, 300);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(png));
    const { user, select, writes } = await setup();

    select(png);
    const crop = await findCrop();
    const move = crop.getByRole("button", { name: "Переместить область обрезки" });
    expect(move.parentElement).toHaveStyle({ left: "0%", top: "0%", width: "100%", height: "100%" });
    fireEvent.keyDown(crop.getByRole("button", { name: /нижний правый угол/ }), {
      key: "ArrowLeft",
      shiftKey: true,
    });
    fireEvent.keyDown(move, { key: "ArrowRight" });
    fireEvent.keyDown(move, { key: "ArrowDown" });
    expect(writes).toEqual([]);

    await user.click(crop.getByRole("button", { name: "Сохранить" }));
    await screen.findByRole("img", { name: "Фото профиля movie_fan_42" });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 5, 5, 280, 280, 0, 0, 280, 280);
    expect(writes.map(({ method }) => method)).toEqual(["PUT"]);
    expect((writes[0].body as FormData).get("file")).not.toBe(png);
  });

  it("removes the uploaded photo from the session, profile and header", async () => {
    decodeAs(300, 300);
    const { scope, select, user, writes } = await setup();

    select(png);
    await user.click((await findCrop()).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(profileImg()).toBeInTheDocument());
    expect(menu().querySelector("img")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Удалить фото" }));
    await waitFor(() => expect(menu().querySelector("img")).toBeNull());

    expect(screen.queryByRole("img", { name: "Фото профиля movie_fan_42" })).not.toBeInTheDocument();
    expect(scope.getState($$session.outputs.$user)?.avatar_url).toBeNull();
    expect(writes.map(({ method }) => method)).toEqual(["PUT", "DELETE"]);
  });

  it("uses the proxy after upload and refreshes the same URL on replacement", async () => {
    vi.stubEnv("VITE_API_PROXY_TARGET", backendOrigin);
    decodeAs(300, 300);
    let rejectUpload = false;
    const { scope, select, storage, user, writes } = await setup(async (request, next) =>
      rejectUpload
        ? next(request)
        : { status: 200, bodyText: JSON.stringify({ avatar_url: absoluteAvatar }), getHeader: () => null },
    );

    select(png);
    await user.click((await findCrop()).getByRole("button", { name: "Сохранить" }));
    expect(await screen.findByRole("img", { name: "Фото профиля movie_fan_42" })).toHaveAttribute("src", avatarPath);
    expect(menu().querySelector("img")).toHaveAttribute("src", avatarPath);

    select(png);
    await user.click((await findCrop()).getByRole("button", { name: "Закрыть" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
    expect(profileImg()).toHaveAttribute("src", avatarPath);
    expect(menu().querySelector("img")).toHaveAttribute("src", avatarPath);

    select(png);
    await user.click((await findCrop()).getByRole("button", { name: "Сохранить" }));
    const refreshedPath = "/api/v1/users/me/avatar?v=version%2B1.1&other=keep";
    await waitFor(() => expect(profileImg()).toHaveAttribute("src", refreshedPath));
    expect(menu().querySelector("img")).toHaveAttribute("src", refreshedPath);
    expect(scope.getState($$session.outputs.$user)?.avatar_url).toBe(absoluteAvatar);
    expect((writes[1].body as FormData).get("file")).toBe(png);

    rejectUpload = true;
    storage.set(MOCK_STORAGE_KEYS.avatarScenario, "error");
    select(png);
    const crop = await findCrop();
    await user.click(crop.getByRole("button", { name: "Сохранить" }));
    await crop.findByRole("alert");
    await user.click(crop.getByRole("button", { name: "Отмена" }));
    expect(profileImg()).toHaveAttribute("src", refreshedPath);
    expect(menu().querySelector("img")).toHaveAttribute("src", refreshedPath);
    expect(writes.map(({ method }) => method)).toEqual(["PUT", "PUT", "PUT"]);
  });

  it("restores the protected image from a new session and keeps it cleared after deletion", async () => {
    vi.stubEnv("VITE_API_PROXY_TARGET", backendOrigin);
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.sessionAvatar, absoluteAvatar);

    const first = await setup(undefined, storage);
    expect(profileImg()).toHaveAttribute("src", avatarPath);
    expect(menu().querySelector("img")).toHaveAttribute("src", avatarPath);
    await act(() => allSettled(routes.home.open, { scope: first.scope, params: {} }));
    expect(menu().querySelector("img")).toHaveAttribute("src", avatarPath);
    first.unmount();

    const second = await setup(undefined, storage);
    expect(profileImg()).toHaveAttribute("src", avatarPath);
    await second.user.click(screen.getByRole("button", { name: "Удалить фото" }));
    await waitFor(() => expect(menu().querySelector("img")).toBeNull());
    second.unmount();

    const third = await setup(undefined, storage);
    expect(menu().querySelector("img")).toBeNull();
    expect(screen.queryByRole("img", { name: "Фото профиля movie_fan_42" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Удалить фото" })).not.toBeInTheDocument();
    expect(third.scope.getState($$session.outputs.$user)?.avatar_url).toBeNull();
  });

  it("falls back on image errors and remounts the header image for another account with the same URL", async () => {
    vi.stubEnv("VITE_API_PROXY_TARGET", backendOrigin);
    const storage = createTestMockStorage();
    storage.set(MOCK_STORAGE_KEYS.sessionAvatar, absoluteAvatar);
    const { scope, writes } = await setup(undefined, storage);

    const headerImage = menu().querySelector("img")!;
    fireEvent.error(profileImg());
    fireEvent.error(headerImage);
    expect(screen.queryByRole("img", { name: "Фото профиля movie_fan_42" })).not.toBeInTheDocument();
    expect(headerImage.hidden).toBe(true);
    expect(writes).toEqual([]);

    await act(() =>
      allSettled($$session.inputs.sessionCreated, {
        scope,
        params: { ...sessionInfo, user: { ...sessionInfo.user, username: "another_user", avatar_url: absoluteAvatar } },
      }),
    );
    const nextImage = screen.getByRole("button", { name: "Меню пользователя another_user" }).querySelector("img");
    expect(nextImage).not.toBe(headerImage);
    expect(nextImage).toHaveAttribute("src", avatarPath);
    expect(nextImage).not.toHaveAttribute("hidden");
  });

  it("keeps a write through navigation, blocks duplicates and discards a late result on account change", async () => {
    decodeAs(300, 300);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { scope, select, user, writes } = await setup(async () => {
      await gate;
      return {
        status: 200,
        bodyText: JSON.stringify({ avatar_url: "https://example.com/old-account.png" }),
        getHeader: () => null,
      };
    });

    select(png);
    const crop = await findCrop();
    await user.click(crop.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    const originalSignal = writes[0].signal;
    expect(crop.getByRole("button", { name: "Сохраняем…" })).toBeDisabled();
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
