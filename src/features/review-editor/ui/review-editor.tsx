import { useUnit } from "effector-react";
import { useEffect, useId, useRef } from "react";

import { cn } from "@/shared/lib/cn";
import { Alert, Button, ConfirmDialog, FormField } from "@/shared/ui";

import { BODY_LIMIT, BODY_MIN, TITLE_LIMIT, VERDICTS } from "../lib/draft";
import { type ReviewEditorModel } from "../model/editor";

const fieldStyle =
  "w-full border-2 border-border-default bg-input px-4 py-3 text-base text-ink outline-link focus-visible:outline-2 focus-visible:outline-offset-2";
const invalidStyle = "border-error-text";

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
  const verdictInput = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (mode === "create" || mode === "edit") verdictInput.current?.focus();
  }, [mode, movieId]);

  if (!mode) return null;

  const editing = mode === "edit";
  const deleting = confirmation === "delete";

  return (
    <>
      {mode !== "delete" && (
        <form
          noValidate
          aria-labelledby={id + "-heading"}
          aria-busy={pending}
          className="flex min-w-0 flex-col gap-5 border-2 border-border-strong bg-card p-5 shadow-hard md:p-8"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <h3 id={id + "-heading"} className="font-heading text-mobile-heading-3 font-bold md:text-heading-3">
            {editing ? "Редактирование отзыва" : "Добавить отзыв"}
          </h3>

          {error && !confirmation && <Alert tone="error">{error}</Alert>}

          <fieldset disabled={pending || Boolean(confirmation)} className="flex min-w-0 flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label htmlFor={id + "-verdict"} className="font-semibold">
                Вердикт
              </label>
              <select
                ref={verdictInput}
                id={id + "-verdict"}
                className={cn(fieldStyle, errors.verdict && invalidStyle)}
                value={draft.verdict}
                required
                aria-invalid={Boolean(errors.verdict)}
                aria-describedby={errors.verdict ? id + "-verdict-error" : undefined}
                onChange={(event) => {
                  const verdict = VERDICTS.find((option) => option.value === event.target.value);
                  if (verdict) changeVerdict(verdict.value);
                }}
                onBlur={() => blur("verdict")}
              >
                <option value="" disabled>
                  Выберите вердикт
                </option>
                {VERDICTS.map(({ label, value }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {errors.verdict && (
                <p id={id + "-verdict-error"} className="text-sm text-error-text">
                  {errors.verdict}
                </p>
              )}
            </div>

            <FormField
              id={id + "-title"}
              inputRef={null}
              label="Заголовок"
              value={draft.title}
              error={errors.title ? { message: errors.title } : null}
              hint={`Необязательно · ${Array.from(draft.title).length}/${TITLE_LIMIT}`}
              onChange={(event) =>
                changeText({
                  field: "title",
                  value: event.currentTarget.value,
                  caret: event.currentTarget.selectionEnd ?? undefined,
                })
              }
              onBlur={() => blur("title")}
            />

            <div className="flex flex-col gap-2">
              <label htmlFor={id + "-body"} className="font-semibold">
                Текст отзыва
              </label>
              <textarea
                id={id + "-body"}
                rows={6}
                className={cn(fieldStyle, "resize-y", errors.body && invalidStyle)}
                required
                aria-invalid={Boolean(errors.body)}
                aria-describedby={[id + "-body-hint", errors.body ? id + "-body-error" : ""].join(" ").trim()}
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
              <p id={id + "-body-hint"} className="flex flex-wrap justify-between gap-2 text-sm text-muted">
                <span>
                  От {BODY_MIN} до {BODY_LIMIT} символов
                </span>
                <span>
                  {Array.from(draft.body).length}/{BODY_LIMIT}
                </span>
              </p>
              {errors.body && (
                <p id={id + "-body-error"} className="text-sm text-error-text">
                  {errors.body}
                </p>
              )}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-3 md:justify-end">
            <Button variant="brand-secondary" isDisabled={pending} onPress={() => cancel()}>
              Отмена
            </Button>
            <Button type="submit" variant="brand" isDisabled={!canSubmit}>
              {editing ? "Сохранить изменения" : "Опубликовать"}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmation)}
        title={deleting ? "Удаление отзыва" : "Сохранение изменений"}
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
