import { createFactory } from "@withease/factories";
import { combine, createEvent, createStore, type Event, sample, type Store } from "effector";
import { readonly } from "patronum";

import { getLoginErrorDetails, normalizeLogin, type SessionCredentials } from "@/entities/session";

import { type ApiError } from "@/shared/api";

export const createLoginCaptchaFactory = createFactory(
  ({ $login, failed, reset }: { $login: Store<string>; failed: Event<ApiError>; reset: Event<void> }) => {
    const requested = createEvent<Pick<SessionCredentials, "login" | "password">>();
    const tokenChanged = createEvent<{ challenge: number; token: string }>();

    const $requiredLogins = createStore<string[]>([]);
    const $token = createStore("", { serialize: "ignore" });
    const $challenge = createStore(0);
    const $account = $login.map((value) => normalizeLogin(value).toLowerCase());
    const $required = combine($requiredLogins, $account, (logins, account) => logins.includes(account));
    const $blocked = combine($required, $token, (required, token) => required && !token);

    const accepted = sample({
      clock: requested,
      source: { required: $required, token: $token },
      filter: ({ required, token }) => !required || token.length > 0,
      fn: ({ required, token }, credentials): SessionCredentials =>
        required ? { ...credentials, captcha_token: token } : credentials,
    });

    sample({
      clock: failed,
      source: { logins: $requiredLogins, account: $account },
      fn: ({ logins, account }, error) => {
        const flag = getLoginErrorDetails(error)?.captcha_required;
        if (flag || error.code === "AUTH_CAPTCHA_REQUIRED" || error.code === "AUTH_CAPTCHA_INVALID") {
          return logins.includes(account) ? logins : [...logins, account];
        }

        // A transport failure gives no new information about the server's attempt counter.
        return flag === false || error.code === "AUTH_LOGIN_LOCKED"
          ? logins.filter((login) => login !== account)
          : logins;
      },
      target: $requiredLogins,
    });

    sample({
      clock: tokenChanged,
      source: { challenge: $challenge, required: $required },
      filter: ({ challenge, required }, event) => required && event.challenge === challenge,
      fn: (_, { token }) => token,
      target: $token,
    });

    sample({
      clock: [$account, reset, accepted],
      source: $challenge,
      fn: (previous) => previous + 1,
      target: $challenge,
    });

    sample({ clock: $challenge, fn: () => "", target: $token });

    sample({ clock: reset, fn: () => [], target: $requiredLogins });

    return {
      inputs: { requested, tokenChanged },
      outputs: { accepted, $required, $blocked, $challenge: readonly($challenge) },
    };
  },
);

export type LoginCaptchaModel = ReturnType<typeof createLoginCaptchaFactory>;
