import { RouterProvider } from "@effector/router-react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "effector-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Routing } from "@/pages";

import { type TransportRequest } from "@/shared/api";
import { router } from "@/shared/routes";

import { jsonResponse } from "../../controlled-transport";
import { sessionInfo, setupApiScope } from "../../session-scope";
import { userEventSetup } from "../../test-utils";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("SmartCaptcha login", () => {
  it.each(["/login", "/"])(
    "shows the challenge after the third failure and signs in with a fresh token on %s",
    async (initialEntry) => {
      vi.stubEnv("VITE_SMARTCAPTCHA_SITE_KEY", "public-key");
      const renderWidget = vi.fn<NonNullable<Window["smartCaptcha"]>["render"]>(() => 0);
      const subscribe = vi.fn<NonNullable<Window["smartCaptcha"]>["subscribe"]>(() => () => {});
      const destroy = vi.fn();
      vi.stubGlobal("smartCaptcha", { render: renderWidget, subscribe, destroy });

      const attempts: TransportRequest[] = [];
      let authenticated = false;
      const { scope } = await setupApiScope({
        initialEntry,
        transport: async (request) => {
          if (request.path === "/auth/login") {
            attempts.push(request);
            if (attempts.length <= 3) {
              return jsonResponse(400, {
                code: "AUTH_INVALID_CREDENTIALS",
                message: "Ошибка входа",
                field: null,
                captcha_required: attempts.length === 3,
              });
            }
            authenticated = true;
          }

          return authenticated
            ? jsonResponse(200, sessionInfo)
            : jsonResponse(401, { code: "SESSION_REQUIRED", message: "Войдите", field: null });
        },
      });

      render(
        <Provider value={scope}>
          <RouterProvider router={router}>
            <Routing />
          </RouterProvider>
        </Provider>,
      );
      const user = userEventSetup();
      if (initialEntry === "/") await user.click(screen.getByRole("button", { name: "Войти" }));
      const form = within(screen.getByRole("form", { name: "Вход в DejaView" }));
      const submit = form.getByRole("button", { name: "Войти" });
      await user.type(form.getByLabelText("Имя пользователя или Email"), "movie_fan_42");

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        expect(form.queryByRole("group", { name: "Проверка SmartCaptcha" })).toBeNull();
        await user.type(form.getByLabelText("Пароль", { selector: "input" }), "wrong");
        await user.click(submit);
        await waitFor(() => expect(form.getByLabelText("Пароль", { selector: "input" })).toHaveValue(""));
      }
      expect(await form.findByRole("group", { name: "Проверка SmartCaptcha" })).toBeVisible();
      await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1));
      expect(submit).toBeDisabled();
      expect(attempts.map(({ body }) => body)).toEqual(Array(3).fill({ login: "movie_fan_42", password: "wrong" }));

      const { sitekey, callback } = renderWidget.mock.calls[0][1];
      expect(sitekey).toBe("public-key");
      act(() => callback("expired"));
      expect(submit).toBeEnabled();
      act(() => subscribe.mock.calls.find(([, event]) => event === "token-expired")![2]());
      expect(submit).toBeDisabled();
      await user.type(form.getByLabelText("Пароль", { selector: "input" }), "correct");
      act(() => callback("fresh"));
      await user.click(submit);
      await screen.findByRole("button", { name: /Меню пользователя/ });
      expect(attempts[3].body).toEqual({ login: "movie_fan_42", password: "correct", captcha_token: "fresh" });
      expect(destroy).toHaveBeenCalledWith(0);
    },
  );
});
