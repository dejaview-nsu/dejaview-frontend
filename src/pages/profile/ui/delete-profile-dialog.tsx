import { useUnit } from "effector-react";

import { ConfirmDialog } from "@/shared/ui";

import { PROFILE_TEXTS } from "../config";
import { $$deleteProfile } from "../model";

const TEXTS = PROFILE_TEXTS.deleteProfileDialog;

export const DeleteProfileDialog = () => {
  const { isOpen, error, pending, dismiss, confirm } = useUnit({
    isOpen: $$deleteProfile.outputs.$isOpen,
    error: $$deleteProfile.outputs.$error,
    pending: $$deleteProfile.outputs.$pending,
    dismiss: $$deleteProfile.inputs.dismissed,
    confirm: $$deleteProfile.inputs.confirmed,
  });

  return (
    <ConfirmDialog
      isOpen={isOpen}
      title={TEXTS.title}
      titleClassName="text-2xl/7.5 font-bold"
      cancelLabel={TEXTS.cancel}
      confirmLabel={TEXTS.confirm}
      closeLabel={TEXTS.close}
      pending={pending}
      error={error}
      destructive
      onCancel={() => dismiss()}
      onConfirm={() => confirm()}
    >
      <p>{TEXTS.text}</p>
    </ConfirmDialog>
  );
};
