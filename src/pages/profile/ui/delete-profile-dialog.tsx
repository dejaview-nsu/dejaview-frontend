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
      cancelLabel={TEXTS.cancel}
      confirmLabel={TEXTS.confirm}
      closeLabel={TEXTS.close}
      pending={pending}
      error={error}
      destructive
      onCancel={() => dismiss()}
      onConfirm={() => confirm()}
    >
      <div className="space-y-4">
        <p>{TEXTS.text}</p>
        <p>{TEXTS.warning}</p>
        <p className="text-sm text-muted">{TEXTS.retained}</p>
      </div>
    </ConfirmDialog>
  );
};
