import { useUnit } from "effector-react";
import { CircleAlert, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button as AriaButton, Dialog, Modal, ModalOverlay } from "react-aria-components";

import { cn } from "@/shared/lib";
import { Alert, Button, ConfirmDialog } from "@/shared/ui";

import { BODY_LIMIT, BODY_MIN, TITLE_LIMIT } from "../lib/draft";
import { type ReviewEditorModel } from "../model/editor";
import { VerdictSelect } from "./verdict-select";

const fieldStyle =
  "w-full border border-border-default bg-input px-4 py-3 text-base text-ink outline-link focus-visible:outline-2 focus-visible:outline-offset-2";
const invalidStyle = "border-error-text";

const FieldError = ({ id, message }: { id: string; message: string }) => (
  <p id={id} className="flex items-start gap-1.5 text-sm text-error-text">
    <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
    {message}
  </p>
);

export const ReviewEditor = ({ model }: { model: ReviewEditorModel }) => {
  const {
    mode,
    movieId,
    draft,
    errors,
    canSubmit,
    confirmation,
    error,
    pending,
    submit,
    confirm,
    dismiss,
    cancel,
    changeVerdict,
    changeText,
    blur,
  } = useUnit({
    mode: model.outputs.$mode,
    movieId: model.outputs.$movieId,
    draft: model.outputs.$draft,
    errors: model.outputs.$errors,
    canSubmit: model.outputs.$canSubmit,
    confirmation: model.outputs.$confirmation,
    error: model.outputs.$error,
    pending: model.outputs.$pending,
    submit: model.inputs.submitted,
    confirm: model.inputs.confirmed,
    dismiss: model.inputs.confirmationDismissed,
    cancel: model.inputs.cancelled,
    changeVerdict: model.inputs.verdictChanged,
    changeText: model.inputs.textChanged,
    blur: model.inputs.blurred,
  });
  const id = useId();
  const verdictInput = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mode === "create" || mode === "edit") verdictInput.current?.focus();
  }, [mode, movieId]);

  if (!mode) return null;

  const editing = mode === "edit";
  const deleting = confirmation === "delete";
  const disabled = pending || Boolean(confirmation);
  const titleCounter = `${Array.from(draft.title).length}/${TITLE_LIMIT}`;
  const bodyCounter = `${Array.from(draft.body).length}/${BODY_LIMIT.toLocaleString("ru-RU")}`;

  const form = (
    <form
      noValidate
      aria-label={editing ? "Редактирование отзыва" : "Добавить отзыв"}
      aria-busy={pending}
      className={cn(
        "flex min-w-0 flex-col gap-6 border border-border-default bg-card p-6 text-ink shadow-hard-xl md:px-12",
        editing && "md:pt-12 md:pb-8",
      )}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !editing && !disabled) {
          event.stopPropagation();
          cancel();
        }
      }}
    >
      {editing && (
        <div className="-mb-4 flex items-start justify-between gap-4">
          <h2 id={id + "-heading"} className="font-heading text-mobile-heading-2 font-bold md:text-heading-2">
            Редактирование отзыва
          </h2>
          <AriaButton
            aria-label="Закрыть редактирование отзыва"
            isDisabled={disabled}
            onPress={() => cancel()}
            className="-mt-1 -mr-2 flex min-h-11 min-w-11 cursor-pointer items-center justify-center outline-link hover:opacity-70 focus-visible:outline-2 disabled:cursor-default disabled:opacity-50"
          >
            <X size={24} strokeWidth={1.75} aria-hidden="true" />
          </AriaButton>
        </div>
      )}

      {error && !confirmation && <Alert tone="error">{error}</Alert>}

      <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-4">
        <div className="mb-6 flex flex-col gap-2">
          <VerdictSelect
            id={id + "-verdict"}
            value={draft.verdict}
            invalid={Boolean(errors.verdict)}
            disabled={disabled}
            buttonRef={verdictInput}
            onChange={changeVerdict}
            onBlur={() => blur("verdict")}
          />
          {errors.verdict && <FieldError id={id + "-verdict-error"} message={errors.verdict} />}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={id + "-title"}>Заголовок</label>
          <div className="relative">
            <input
              id={id + "-title"}
              className={cn(fieldStyle, "h-12 pr-20", errors.title && invalidStyle)}
              value={draft.title}
              aria-invalid={Boolean(errors.title)}
              aria-describedby={[id + "-title-counter", errors.title ? id + "-title-error" : ""].join(" ").trim()}
              onChange={(event) =>
                changeText({
                  field: "title",
                  value: event.currentTarget.value,
                  caret: event.currentTarget.selectionEnd ?? undefined,
                })
              }
              onBlur={() => blur("title")}
            />
            <span
              id={id + "-title-counter"}
              className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm text-muted"
            >
              {titleCounter}
            </span>
          </div>
          {errors.title && <FieldError id={id + "-title-error"} message={errors.title} />}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={id + "-body"}>
            Текст отзыва <span aria-hidden="true">*</span>
          </label>
          <div className="relative">
            <textarea
              id={id + "-body"}
              rows={6}
              className={cn(
                fieldStyle,
                "block h-48 min-h-48 resize-y pb-10 leading-relaxed",
                errors.body && invalidStyle,
              )}
              required
              aria-invalid={Boolean(errors.body)}
              aria-describedby={[id + "-body-counter", id + (errors.body ? "-body-error" : "-body-hint")].join(" ")}
              value={draft.body}
              onChange={(event) =>
                changeText({
                  field: "body",
                  value: event.currentTarget.value,
                  caret: event.currentTarget.selectionEnd ?? undefined,
                })
              }
              onBlur={() => blur("body")}
            />
            <span
              id={id + "-body-counter"}
              className="pointer-events-none absolute right-4 bottom-3 bg-input pl-2 text-sm text-muted"
            >
              {bodyCounter}
            </span>
          </div>
          {errors.body ? (
            <FieldError id={id + "-body-error"} message={errors.body} />
          ) : (
            <p id={id + "-body-hint"} className="text-sm text-muted">
              Минимум {BODY_MIN} символов
            </p>
          )}
        </div>
      </fieldset>

      <div className="flex justify-end pt-2">
        <Button type="submit" variant="brand" isDisabled={!canSubmit}>
          {editing ? "Сохранить изменения" : "Опубликовать"}
        </Button>
      </div>
    </form>
  );

  return (
    <>
      {mode === "create" && form}

      <ModalOverlay
        isOpen={editing}
        isDismissable={!disabled}
        isKeyboardDismissDisabled={disabled}
        onOpenChange={(open) => {
          if (!open && !disabled) cancel();
        }}
        className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-header/60 px-4 py-8 font-body md:px-6 md:py-16"
      >
        <Modal className="my-auto w-full max-w-[48.75rem] outline-none">
          <Dialog aria-labelledby={id + "-heading"} className="outline-none">
            {form}
          </Dialog>
        </Modal>
      </ModalOverlay>

      <ConfirmDialog
        isOpen={Boolean(confirmation)}
        title={deleting ? "Удалить отзыв?" : "Сохранить изменения?"}
        destructive={deleting}
        cancelLabel="Нет"
        confirmLabel="Да"
        closeLabel="Закрыть подтверждение"
        pending={pending}
        error={error}
        onCancel={dismiss}
        onConfirm={confirm}
      >
        {deleting
          ? "Вы уверены, что хотите удалить отзыв? Отзыв нельзя будет восстановить"
          : "Вы уверены, что хотите сохранить изменения? Изменения нельзя будет отменить"}
      </ConfirmDialog>
    </>
  );
};
