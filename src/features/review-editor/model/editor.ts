import { concurrency, createMutation, onAbort } from "@farfetched/core";
import { createFactory } from "@withease/factories";
import { combine, createEvent, createStore, merge, sample } from "effector";
import { readonly } from "patronum";

import {
  CLIENT_ERRORS,
  createMovieReview,
  deleteMovieReview,
  type MovieReview,
  type ReviewPayload,
  toApiError,
  updateMovieReview,
} from "@/shared/api";

import {
  BODY_LIMIT,
  changedFields,
  type DraftField,
  emptyDraft,
  limitInput,
  type ReviewDraft,
  TITLE_LIMIT,
  validateDraft,
  type Verdict,
} from "../lib/draft";

type ExistingReview = { movieId: number; review: MovieReview };
type Context =
  { mode: "create"; movieId: number } | ({ mode: "edit" } & ExistingReview) | ({ mode: "delete" } & ExistingReview);
type WriteRequest =
  | { context: Exclude<Context, { mode: "delete" }>; payload: ReviewPayload }
  | { context: Extract<Context, { mode: "delete" }> };

const failureMessage = (code: string) => {
  switch (code) {
    case "REVIEW_ALREADY_EXISTS":
      return "У вас уже есть отзыв об этом фильме";
    case "REVIEW_NOT_FOUND":
      return "Отзыв уже удалён";
    case "REVIEW_NOT_OWNER":
      return "Изменять можно только свой отзыв";
    case "VALIDATION_ERROR":
      return "Проверьте поля отзыва";
    case "RATE_LIMITED":
      return CLIENT_ERRORS.RATE_LIMITED;
    default:
      return "Не удалось выполнить действие. Попробуйте ещё раз";
  }
};

export const createReviewEditor = createFactory(() => {
  const createOpened = createEvent<number>();
  const editOpened = createEvent<ExistingReview>();
  const deleteOpened = createEvent<ExistingReview>();
  const deactivated = createEvent();
  const cancelled = createEvent();
  const submitted = createEvent();
  const confirmed = createEvent();
  const confirmationDismissed = createEvent();
  const verdictChanged = createEvent<Verdict>();
  const textChanged = createEvent<{ field: "title" | "body"; value: string; caret?: number }>();
  const blurred = createEvent<DraftField>();
  const opened = createEvent<Context>();
  const closed = createEvent();
  const writeRequested = createEvent<WriteRequest>();
  const saved = createEvent<ExistingReview>();
  const deleted = createEvent<{ movieId: number; reviewId: number }>();

  const mutation = createMutation({
    name: "reviews.write",
    handler: async (request: WriteRequest) => {
      const controller = new AbortController();
      const signal = controller.signal;

      onAbort(() => controller.abort());

      if (!("payload" in request)) {
        await deleteMovieReview({ reviewId: request.context.review.review_id, signal });
        return { movieId: request.context.movieId, reviewId: request.context.review.review_id };
      }

      const { context, payload } = request;
      const review =
        context.mode === "create"
          ? await createMovieReview({ movieId: context.movieId, payload, signal })
          : await updateMovieReview({
              reviewId: context.review.review_id,
              payload: changedFields(context.review, payload),
              signal,
            });

      return { movieId: context.movieId, review };
    },
  });

  const $context = createStore<Context | null>(null);
  const $draft = createStore<ReviewDraft>(emptyDraft);
  const $touched = createStore<Partial<Record<DraftField, boolean>>>({});
  const $confirmSave = createStore(false);
  const $pending = createStore(false);
  const $error = createStore<string | null>(null);

  const $mode = $context.map((context) => context?.mode ?? null);
  const $movieId = $context.map((context) => context?.movieId ?? null);
  const $validation = $draft.map(validateDraft);
  const $errors = combine($validation, $touched, (errors, touched) => ({
    verdict: touched.verdict ? errors.verdict : null,
    title: touched.title ? errors.title : null,
    body: touched.body ? errors.body : null,
  }));

  const $editable = combine(
    $mode,
    $pending,
    $confirmSave,
    (mode, pending, confirming) => (mode === "create" || mode === "edit") && !pending && !confirming,
  );

  const $hasChanges = combine(
    $context,
    $draft,
    (context, draft) => context?.mode !== "edit" || Object.keys(changedFields(context.review, draft)).length > 0,
  );

  const $canSubmit = combine(
    $validation,
    $editable,
    $hasChanges,
    (errors, editable, hasChanges) => editable && hasChanges && Object.values(errors).every((error) => !error),
  );

  const $confirmation = combine($mode, $confirmSave, (mode, confirmSave) => {
    if (mode === "delete") return "delete";
    return mode === "edit" && confirmSave ? "edit" : null;
  });

  const reset = merge([opened, closed]);

  concurrency(mutation, { strategy: "TAKE_LATEST", abortAll: reset });

  sample({ clock: createOpened, fn: (movieId): Context => ({ mode: "create", movieId }), target: opened });

  sample({ clock: editOpened, fn: (item): Context => ({ mode: "edit", ...item }), target: opened });

  sample({ clock: deleteOpened, fn: (item): Context => ({ mode: "delete", ...item }), target: opened });

  sample({ clock: opened, target: $context });

  sample({ clock: [deactivated, saved, deleted], fn: () => undefined, target: closed });

  sample({ clock: cancelled, source: $pending, filter: (pending) => !pending, fn: () => undefined, target: closed });

  sample({ clock: closed, fn: () => null, target: $context });

  sample({
    clock: reset,
    fn: (context): ReviewDraft =>
      context?.mode === "edit"
        ? { verdict: context.review.verdict, title: context.review.title ?? "", body: context.review.body }
        : emptyDraft,
    target: $draft,
  });

  sample({ clock: reset, fn: () => ({}), target: $touched });

  sample({ clock: [reset, writeRequested], fn: () => null, target: $error });

  sample({ clock: reset, fn: () => false, target: [$pending, $confirmSave] });

  sample({
    clock: verdictChanged,
    source: $draft,
    filter: $editable,
    fn: (draft, verdict) => ({ ...draft, verdict }),
    target: $draft,
  });

  sample({
    clock: textChanged,
    source: $draft,
    filter: $editable,
    fn: (draft, { field, value, caret }) => ({
      ...draft,
      [field]: limitInput(value, field === "body" ? BODY_LIMIT : TITLE_LIMIT, caret),
    }),
    target: $draft,
  });

  sample({
    clock: blurred,
    source: $touched,
    fn: (touched, field) => ({ ...touched, [field]: true }),
    target: $touched,
  });

  const validSubmit = sample({ clock: submitted, filter: $canSubmit });

  sample({
    clock: validSubmit,
    source: $mode,
    filter: (mode) => mode === "edit",
    fn: () => true,
    target: $confirmSave,
  });

  const confirmAccepted = sample({
    clock: confirmed,
    source: { confirmation: $confirmation, pending: $pending },
    filter: ({ confirmation, pending }) => confirmation !== null && !pending,
  });

  const dismissed = sample({
    clock: confirmationDismissed,
    source: $confirmation,
    filter: $pending.map((value) => !value),
  });

  sample({
    clock: dismissed,
    filter: (confirmation) => confirmation === "delete",
    fn: () => undefined,
    target: closed,
  });

  sample({ clock: dismissed, fn: () => false, target: $confirmSave });

  sample({ clock: dismissed, fn: () => null, target: $error });

  const publishRequested = sample({ clock: validSubmit, source: $mode, filter: (mode) => mode === "create" });

  const requested = sample({
    clock: [publishRequested, confirmAccepted],
    source: { context: $context, draft: $draft },
    fn: ({ context, draft }): WriteRequest | null => {
      if (!context) return null;
      if (context.mode === "delete") return { context };
      if (!draft.verdict) return null;

      return { context, payload: { verdict: draft.verdict, title: draft.title || null, body: draft.body } };
    },
  });

  sample({ clock: requested, filter: (request): request is WriteRequest => request !== null, target: writeRequested });

  sample({ clock: writeRequested, fn: () => true, target: $pending });

  sample({ clock: writeRequested, target: mutation.start });

  const succeeded = sample({
    clock: mutation.finished.success,
    source: $context,
    filter: (context, { params }) => context !== null && context === params.context,
    fn: (_, { result }) => result,
  });

  sample({
    clock: succeeded,
    filter: (result): result is ExistingReview => result.review !== undefined,
    target: saved,
  });

  sample({
    clock: succeeded,
    filter: (result): result is { movieId: number; reviewId: number } => result.reviewId !== undefined,
    target: deleted,
  });

  const failed = sample({
    clock: mutation.finished.failure,
    source: $context,
    filter: (context, { params }) => context !== null && context === params.context,
    fn: (_, { error, params }) => ({ code: toApiError(error).code, movieId: params.context.movieId }),
  });

  sample({ clock: failed, fn: () => false, target: $pending });

  sample({ clock: failed, fn: ({ code }) => failureMessage(code), target: $error });

  const invalidated = sample({
    clock: failed,
    filter: ({ code }) => ["REVIEW_ALREADY_EXISTS", "REVIEW_NOT_FOUND", "REVIEW_NOT_OWNER"].includes(code),
    fn: ({ movieId }) => ({ movieId }),
  });

  return {
    inputs: {
      createOpened,
      editOpened,
      deleteOpened,
      deactivated,
      cancelled,
      submitted,
      confirmed,
      confirmationDismissed,
      verdictChanged,
      textChanged,
      blurred,
    },
    outputs: {
      saved: readonly(saved),
      deleted: readonly(deleted),
      invalidated,
      $mode,
      $movieId,
      $draft: readonly($draft),
      $errors,
      $canSubmit,
      $confirmation,
      $error: readonly($error),
      $pending: readonly($pending),
    },
    __: { mutation },
  };
});

export type ReviewEditorModel = ReturnType<typeof createReviewEditor>;
