import { concurrency, createMutation, onAbort } from "@farfetched/core";
import { createFactory, invoke } from "@withease/factories";
import { combine, createEffect, createEvent, createStore, merge, sample } from "effector";

import { $$session } from "@/entities/session";

import { isSessionError, toApiError } from "@/shared/api";

import { deleteAvatar, uploadAvatar } from "../api/request";
import { AVATAR_ERRORS, type AvatarImage, type Crop, cropAvatar, validateAvatar } from "../lib/image";

type Selection = { file: File };
type Write = { type: "upload"; image: AvatarImage; crop?: Crop } | { type: "delete" };

export const createAvatarFactory = createFactory(() => {
  const fileSelected = createEvent<File>();
  const selectionStarted = createEvent<Selection>();
  const cropConfirmed = createEvent<Crop>();
  const cropCancelled = createEvent();
  const deletePressed = createEvent();
  const closed = createEvent();
  const writeRequested = createEvent<Write>();

  const validateFx = createEffect(({ file }: Selection) => validateAvatar(file));
  const mutation = createMutation({
    handler: async (write: Write) => {
      const controller = new AbortController();
      onAbort(() => controller.abort());

      if (write.type === "delete") return deleteAvatar(controller.signal);

      const file = write.crop ? await cropAvatar(write.image, write.crop) : write.image.file;
      controller.signal.throwIfAborted();

      return uploadAvatar(file, controller.signal);
    },
  });

  concurrency(mutation, { strategy: "TAKE_LATEST", abortAll: $$session.outputs.sessionReplaced });

  const $selection = createStore<Selection | null>(null);
  const $draft = createStore<AvatarImage | null>(null);
  const $error = createStore<string | null>(null);

  const $pending = combine($selection, mutation.$pending, (selection, writing) => selection !== null || writing);
  const $canEdit = combine(
    $$session.outputs.$isAuthenticated,
    $$session.outputs.$isSigningOut,
    $$session.outputs.$isSigningIn,
    (authenticated, signingOut, signingIn) => authenticated && !signingOut && !signingIn,
  );
  const reset = merge([closed, $$session.outputs.sessionReplaced]);

  sample({
    clock: fileSelected,
    source: { canEdit: $canEdit, pending: $pending },
    filter: ({ canEdit, pending }) => canEdit && !pending,
    fn: (_, file) => ({ file }),
    target: selectionStarted,
  });

  sample({ clock: selectionStarted, target: [$selection, validateFx] });

  const validated = sample({
    clock: validateFx.done,
    source: $selection,
    filter: (selection, { params }) => selection === params,
    fn: (_, { result }) => result,
  });

  const invalid = sample({
    clock: validateFx.fail,
    source: $selection,
    filter: (selection, { params }) => selection === params,
    fn: (_, { error }) => error.message,
  });

  sample({ clock: [validated, invalid, reset], fn: () => null, target: $selection });

  sample({
    clock: validated,
    filter: ({ width, height }) => width !== height,
    target: $draft,
  });

  sample({
    clock: validated,
    filter: ({ width, height }) => width === height,
    fn: (image): Write => ({ type: "upload", image }),
    target: writeRequested,
  });

  sample({
    clock: cropConfirmed,
    source: $draft,
    filter: (draft) => draft !== null,
    fn: (image, crop): Write => ({ type: "upload", image: image!, crop }),
    target: writeRequested,
  });

  sample({
    clock: deletePressed,
    source: { url: $$session.outputs.$avatarUrl, pending: $pending },
    filter: ({ url, pending }) => url !== null && !pending,
    fn: (): Write => ({ type: "delete" }),
    target: writeRequested,
  });

  sample({
    clock: writeRequested,
    source: { canEdit: $canEdit, pending: mutation.$pending },
    filter: ({ canEdit, pending }) => canEdit && !pending,
    fn: (_, write) => write,
    target: mutation.start,
  });

  sample({ clock: [reset, cropCancelled, mutation.finished.success], fn: () => null, target: $draft });

  sample({ clock: [reset, cropCancelled, selectionStarted, mutation.start], fn: () => null, target: $error });

  sample({ clock: invalid, target: $error });

  sample({
    clock: mutation.finished.failure,
    filter: ({ error }) => !isSessionError(error),
    fn: ({ error }) => {
      if (error instanceof Error && Object.values<string>(AVATAR_ERRORS).includes(error.message)) return error.message;

      const apiError = toApiError(error);
      return AVATAR_ERRORS[apiError.code as keyof typeof AVATAR_ERRORS] ?? apiError.message;
    },
    target: $error,
  });

  sample({
    clock: mutation.finished.failure,
    filter: ({ error }) => isSessionError(error),
    target: $$session.inputs.sessionInvalidated,
  });

  sample({
    clock: mutation.finished.success,
    fn: ({ result }) => result,
    target: $$session.inputs.avatarChanged,
  });

  return {
    inputs: { fileSelected, cropConfirmed, cropCancelled, deletePressed, closed },
    outputs: { $draft, $error, $pending, $canEdit },
    __: { validateFx, mutation },
  };
});

export const $$profileAvatar = invoke(createAvatarFactory);
