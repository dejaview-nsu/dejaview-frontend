import { createFactory, invoke } from "@withease/factories";
import { combine, createEvent, createStore, sample, type Store } from "effector";
import { interval, readonly } from "patronum";

import { createLoginCaptchaFactory } from "@/features/login-captcha";
import { createOidcStartFactory } from "@/features/oidc-sign-in";
import { createResendConfirmationFactory } from "@/features/resend-confirmation";

import { type $$session, getLoginErrorMessages, normalizeLogin } from "@/entities/session";

import { type ApiError } from "@/shared/api";

import {
  emptyLoginValues,
  type LoginErrors,
  type LoginField,
  type LoginValues,
  validateLoginForm,
} from "../lib/validation";

export const createLoginFormFactory = createFactory(
  ({ session, $active }: { session: typeof $$session; $active: Store<boolean> }) => {
    const $$resend = invoke(createResendConfirmationFactory);
    const $$oidcStart = invoke(createOidcStartFactory, { origin: "login", $blocked: session.outputs.$isSigningIn });

    const fieldChanged = createEvent<{ field: LoginField; value: string }>();
    const fieldBlurred = createEvent<LoginField>();
    const submitted = createEvent();
    const reset = createEvent();
    const resetStarted = createEvent<boolean>();
    const loginFailed = createEvent<ApiError>();
    const focusRequested = createEvent<LoginField>();
    const lockStarted = createEvent();
    const lockStopped = createEvent();

    const $values = createStore<LoginValues>(emptyLoginValues);
    const $checked = createStore<LoginField[]>([]);
    const $serverError = createStore<ApiError | null>(null);
    const $submittedLogin = createStore("");
    const $ownsSignIn = createStore(false);
    const $confirmationSent = createStore(false);
    const $focusRequest = createStore<{ field: LoginField; id: number } | null>(null);
    const $lockSeconds = createStore(0);

    const { tick: lockTick } = interval({ timeout: 1000, start: lockStarted, stop: lockStopped });

    const $login = $values.map((values) => values.login);
    const $$captcha = invoke(createLoginCaptchaFactory, { $login, failed: loginFailed, reset });

    const $pending = session.outputs.$isSigningIn;
    const $oidcPending = $$oidcStart.outputs.$pending;
    const $lockMinutes = $lockSeconds.map((seconds) => Math.ceil(seconds / 60));
    const $clientErrors = $values.map(validateLoginForm);
    const $errors = combine($clientErrors, $checked, (errors, checked): LoginErrors => ({
      login: checked.includes("login") ? errors.login : null,
      password: checked.includes("password") ? errors.password : null,
    }));
    const $messages = combine($serverError, $submittedLogin, $lockMinutes, (error, login, minutes) =>
      error
        ? getLoginErrorMessages(
            error.code === "AUTH_LOGIN_LOCKED" && minutes > 0 ? { ...error, retryAfter: minutes * 60 } : error,
            login,
          )
        : [],
    );
    const $emailNotConfirmed = $serverError.map((error) => error?.code === "AUTH_EMAIL_NOT_CONFIRMED");
    const $locked = $lockSeconds.map((seconds) => seconds > 0);
    const $accountBlocked = $serverError.map((error) => error?.code === "AUTH_ACCOUNT_BLOCKED");

    const validated = sample({
      clock: submitted,
      source: { values: $values, active: $active, pending: $pending, locked: $locked, oidcPending: $oidcPending },
      filter: ({ active, pending, locked, oidcPending }) => active && !pending && !locked && !oidcPending,
      fn: ({ values }) => ({ values, errors: validateLoginForm(values) }),
    });

    sample({
      clock: validated,
      filter: ({ errors }) => errors.login === null && errors.password === null,
      fn: ({ values }) => ({ login: normalizeLogin(values.login), password: values.password }),
      target: $$captcha.inputs.requested,
    });

    sample({
      clock: fieldChanged,
      source: { values: $values, pending: $pending, locked: $locked },
      filter: ({ pending, locked }) => !pending && !locked,
      fn: ({ values }, { field, value }) => ({ ...values, [field]: value }),
      target: $values,
    });

    sample({
      clock: fieldBlurred,
      source: $checked,
      filter: (checked, field) => !checked.includes(field),
      fn: (checked, field) => [...checked, field],
      target: $checked,
    });

    sample({ clock: validated, fn: () => ["login", "password"] as LoginField[], target: $checked });

    sample({
      clock: validated,
      filter: ({ errors }) => errors.login !== null || errors.password !== null,
      fn: ({ errors }) => (errors.login !== null ? ("login" as const) : ("password" as const)),
      target: focusRequested,
    });

    sample({ clock: $$captcha.outputs.accepted, fn: ({ login }) => login, target: $submittedLogin });

    sample({ clock: $$captcha.outputs.accepted, fn: () => null, target: $serverError });

    sample({ clock: $$captcha.outputs.accepted, fn: () => false, target: $confirmationSent });

    sample({ clock: $$captcha.outputs.accepted, target: $$resend.inputs.reset });

    sample({ clock: $$captcha.outputs.accepted, fn: () => true, target: $ownsSignIn });

    sample({ clock: $$captcha.outputs.accepted, target: session.inputs.signedIn });

    sample({ clock: $pending, filter: (pending) => !pending, fn: () => false, target: $ownsSignIn });

    sample({
      clock: session.outputs.$loginError,
      source: $active,
      filter: (active, error) => active && error !== null,
      fn: (_, error) => error as ApiError,
      target: loginFailed,
    });

    sample({ clock: loginFailed, target: $serverError });

    sample({
      clock: loginFailed,
      filter: (error) => error.code === "AUTH_LOGIN_LOCKED",
      fn: (error) => Math.max(0, error.retryAfter ?? 0),
      target: $lockSeconds,
    });

    sample({ clock: $lockSeconds, filter: (seconds) => seconds > 0, target: lockStarted });

    sample({ clock: lockTick, source: $lockSeconds, fn: (seconds) => Math.max(0, seconds - 1), target: $lockSeconds });

    sample({ clock: $lockSeconds, filter: (seconds) => seconds === 0, target: lockStopped });

    sample({
      clock: lockStopped,
      source: $serverError,
      filter: (error) => error?.code === "AUTH_LOGIN_LOCKED",
      fn: () => null,
      target: $serverError,
    });

    sample({ clock: loginFailed, source: $values, fn: (values) => ({ ...values, password: "" }), target: $values });

    sample({
      clock: loginFailed,
      source: $checked,
      fn: (checked) => checked.filter((field) => field !== "password"),
      target: $checked,
    });

    sample({
      clock: loginFailed,
      source: $submittedLogin,
      filter: (_, error) => error.code === "AUTH_EMAIL_NOT_CONFIRMED",
      fn: (login) => ({ request: { login }, resendAfter: 0 }),
      target: $$resend.inputs.started,
    });

    sample({ clock: $$resend.outputs.sent, fn: () => true, target: $confirmationSent });

    sample({
      clock: focusRequested,
      source: $focusRequest,
      fn: (previous, field) => ({ field, id: (previous?.id ?? 0) + 1 }),
      target: $focusRequest,
    });

    sample({ clock: $active, filter: (active) => !active, target: reset });

    // Capture ownership before clearing the form; another form may own the pending login.
    sample({
      clock: reset,
      source: { ownsSignIn: $ownsSignIn, pending: $pending },
      fn: ({ ownsSignIn, pending }) => ownsSignIn && pending,
      target: resetStarted,
    });

    sample({ clock: resetStarted, filter: Boolean, target: session.inputs.signInCancelled });

    sample({ clock: resetStarted, target: $$resend.inputs.reset });

    sample({ clock: resetStarted, target: $$oidcStart.inputs.reset });

    sample({ clock: resetStarted, fn: () => emptyLoginValues, target: $values });

    sample({ clock: resetStarted, fn: () => [], target: $checked });

    sample({ clock: resetStarted, fn: () => null, target: [$serverError, $focusRequest] });

    sample({ clock: resetStarted, fn: () => "", target: $submittedLogin });

    sample({ clock: resetStarted, fn: () => false, target: [$ownsSignIn, $confirmationSent] });

    sample({ clock: resetStarted, fn: () => 0, target: $lockSeconds });

    sample({ clock: resetStarted, target: lockStopped });

    return {
      inputs: { fieldChanged, fieldBlurred, submitted, reset },
      outputs: {
        $$captcha,
        $$resend,
        $$oidcStart,
        $values: readonly($values),
        $errors,
        $messages,
        $pending,
        $emailNotConfirmed,
        $locked,
        $accountBlocked,
        $confirmationSent: readonly($confirmationSent),
        $focusRequest: readonly($focusRequest),
      },
    };
  },
);

export type LoginFormModel = ReturnType<typeof createLoginFormFactory>;
