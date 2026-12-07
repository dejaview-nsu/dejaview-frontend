import { useUnit } from "effector-react";
import { LoaderCircle, Pencil, X } from "lucide-react";
import { useId, useRef } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Heading, Modal, ModalOverlay } from "react-aria-components";

import { $$session } from "@/entities/session";

import { cn } from "@/shared/lib/cn";
import { Alert, Button, FormField } from "@/shared/ui";

import { $$changeUsername } from "../model/form";

export const ChangeUsernameDialog = ({ triggerLabel }: { triggerLabel: string }) => {
  const { open, value, fieldError, formError, pending, canSubmit, canOpen, start, edit, cancel, submit } = useUnit({
    open: $$changeUsername.outputs.$isOpen,
    value: $$changeUsername.outputs.$value,
    fieldError: $$changeUsername.outputs.$fieldError,
    formError: $$changeUsername.outputs.$formError,
    pending: $$changeUsername.outputs.$pending,
    canSubmit: $$changeUsername.outputs.$canSubmit,
    canOpen: $$session.outputs.$canUpdateUser,
    start: $$changeUsername.inputs.opened,
    edit: $$changeUsername.inputs.changed,
    cancel: $$changeUsername.inputs.cancelled,
    submit: $$changeUsername.inputs.submitted,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  return (
    <DialogTrigger
      isOpen={open}
      onOpenChange={(isOpen) => {
        if (isOpen) start();
        else cancel();
      }}
    >
      <AriaButton
        aria-label={triggerLabel}
        isDisabled={!canOpen || pending}
        className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center text-link outline-link hover:opacity-70 data-[focus-visible]:outline-2"
      >
        <Pencil className="size-6 md:size-7" strokeWidth={1.75} aria-hidden="true" />
      </AriaButton>
      <ModalOverlay
        isDismissable={!pending}
        isKeyboardDismissDisabled={pending}
        className="fixed inset-0 z-50 flex items-center-safe justify-center overflow-y-auto bg-header/60 px-4.5 py-6 font-body"
      >
        <Modal className="w-full max-w-110 border-2 border-border-strong bg-card text-ink shadow-hard-xl outline-none">
          <Dialog className="flex flex-col gap-3 px-7.5 pt-6 pb-8 outline-none md:gap-6 md:px-8 md:pt-8">
            <div className="flex items-center justify-between gap-1">
              <Heading slot="title" className="font-heading text-2xl font-bold">
                Изменить имя
              </Heading>
              <AriaButton
                aria-label="Закрыть окно изменения имени"
                isDisabled={pending}
                onPress={() => cancel()}
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center outline-link hover:opacity-70 disabled:cursor-default disabled:opacity-50"
              >
                <X size={20} strokeWidth={1.75} aria-hidden="true" />
              </AriaButton>
            </div>

            <form
              noValidate
              aria-busy={pending}
              className={cn("flex flex-col gap-2.5", fieldError ? "md:gap-5" : "md:gap-2")}
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              <FormField
                id={inputId}
                inputRef={inputRef}
                label="Новое имя пользователя"
                name="username"
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                autoFocus
                spellCheck={false}
                readOnly={pending}
                value={value}
                onChange={(event) => edit(event.currentTarget.value)}
                error={fieldError}
                errorClassName="md:mt-3"
                hint="От 3 до 30 символов: латинские буквы, цифры и _"
              />

              {formError && <Alert tone="error">{formError}</Alert>}

              <div className="grid grid-cols-2 gap-4">
                <Button
                  variant="brand-secondary"
                  className="min-w-0 px-1"
                  isDisabled={pending}
                  onPress={() => cancel()}
                >
                  Отмена
                </Button>
                <Button
                  type="submit"
                  variant={pending ? "brand-loading" : "brand"}
                  className="min-w-0 gap-1 px-1 disabled:border-disabled-text"
                  isDisabled={!canSubmit}
                >
                  {pending && (
                    <LoaderCircle size={16} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                  )}
                  Сохранить
                </Button>
              </div>
            </form>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  );
};
