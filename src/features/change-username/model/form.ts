import { concurrency, createMutation } from "@farfetched/core";
import { createFactory, invoke } from "@withease/factories";
import { combine, createEvent, createStore, sample } from "effector";

import { $$session, USERNAME_TAKEN_MESSAGE, validateUsername } from "@/entities/session";

import { type ApiError, isSessionError, toApiError } from "@/shared/api";

import { changeUsername } from "../api/request";

type Draft = {
  value: string;
  edited: boolean;
  taken: readonly string[];
  error: ApiError | null;
};

const isTaken = (error: ApiError) => error.status === 409 && error.code === "AUTH_USERNAME_TAKEN";

export const createChangeUsernameFactory = createFactory(() => {
  const opened = createEvent();
  const cancelled = createEvent();
  const closed = createEvent();
  const changed = createEvent<string>();
  const submitted = createEvent();

  const mutation = createMutation({ name: "profile.changeUsername", handler: changeUsername });

  concurrency(mutation, { strategy: "TAKE_LATEST", abortAll: $$session.outputs.sessionReplaced });

  const $draft = createStore<Draft | null>(null);
  const $isOpen = $draft.map((draft) => draft !== null);
  const $value = $draft.map((draft) => draft?.value ?? "");
  const $validation = $value.map(validateUsername);
  const $taken = $draft.map((draft) => draft?.taken.includes(draft.value.toLowerCase()) ?? false);
  const $fieldError = combine($draft, $validation, $taken, (draft, validation, taken) => {
    if (taken) return { message: USERNAME_TAKEN_MESSAGE };

    if (draft?.error?.field === "username") return { message: draft.error.message };

    return draft?.edited ? validation : null;
  });
  const $formError = $draft.map((draft) =>
    draft?.error?.field !== "username" ? (draft?.error?.message ?? null) : null,
  );
  const $canSubmit = combine(
    {
      draft: $draft,
      validation: $validation,
      taken: $taken,
      pending: mutation.$pending,
      user: $$session.outputs.$user,
      allowed: $$session.outputs.$canUpdateUser,
    },
    ({ draft, validation, taken, pending, user, allowed }) =>
      allowed &&
      user !== null &&
      draft !== null &&
      draft.value !== user.username &&
      draft.error?.field !== "username" &&
      !validation &&
      !taken &&
      !pending,
  );

  sample({
    clock: opened,
    source: { allowed: $$session.outputs.$canUpdateUser, pending: mutation.$pending, draft: $draft },
    filter: ({ allowed, pending, draft }) => allowed && !pending && draft === null,
    fn: (): Draft => ({ value: "", edited: false, taken: [], error: null }),
    target: $draft,
  });

  sample({
    clock: changed,
    source: { draft: $draft, pending: mutation.$pending },
    filter: ({ draft, pending }, value) => draft !== null && !pending && draft.value !== value,
    fn: ({ draft }, value): Draft => ({ ...draft!, value, edited: true, error: null }),
    target: $draft,
  });

  sample({
    clock: submitted,
    source: $value,
    filter: $canSubmit,
    target: mutation.start,
  });

  sample({
    clock: mutation.start,
    source: $draft,
    filter: (draft) => draft !== null && draft.error !== null,
    fn: (draft): Draft => ({ ...draft!, error: null }),
    target: $draft,
  });

  const failed = sample({
    clock: mutation.finished.failure,
    fn: ({ params, error }) => ({ username: params, error: toApiError(error) }),
  });

  sample({
    clock: failed,
    filter: ({ error }) => isSessionError(error),
    target: $$session.inputs.sessionInvalidated,
  });

  sample({
    clock: failed,
    source: $draft,
    filter: (draft, { error, username }) => draft?.value === username && !isSessionError(error),
    fn: (draft, { error, username }): Draft =>
      isTaken(error) ? { ...draft!, taken: [...draft!.taken, username.toLowerCase()] } : { ...draft!, error },
    target: $draft,
  });

  sample({ clock: mutation.finished.success, fn: ({ params }) => params, target: $$session.inputs.usernameSaved });

  sample({ clock: cancelled, filter: mutation.$pending.map((pending) => !pending), target: closed });

  sample({
    clock: [closed, $$session.outputs.sessionReplaced, mutation.finished.success],
    fn: () => null,
    target: $draft,
  });

  return {
    inputs: { opened, cancelled, closed, changed, submitted },
    outputs: { $isOpen, $value, $fieldError, $formError, $canSubmit, $pending: mutation.$pending },
    __: { mutation },
  };
});

export const $$changeUsername = invoke(createChangeUsernameFactory);
