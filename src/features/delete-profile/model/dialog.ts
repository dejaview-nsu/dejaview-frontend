import { concurrency, createMutation } from "@farfetched/core";
import { createFactory } from "@withease/factories";
import { createEvent, createStore, merge, sample, type Store, type Unit } from "effector";
import { not, readonly } from "patronum";

import { type ApiError, isSessionError, toApiError } from "@/shared/api";
import { INTERNAL_ERROR_MESSAGE } from "@/shared/config/auth-messages";

import { deleteProfile } from "../api/request";

type Request = { revision: number };

export const createDeleteProfileFactory = createFactory(
  ({ $authenticated, sessionChanged }: { $authenticated: Store<boolean>; sessionChanged: Unit<void> }) => {
    const opened = createEvent();
    const dismissed = createEvent();
    const closed = createEvent();
    const confirmed = createEvent();
    const requested = createEvent<Request>();
    const deleted = createEvent();
    const unauthorized = createEvent<ApiError>();

    const mutation = createMutation<Request, void>({ name: "profile.delete", handler: deleteProfile });

    const $isOpen = createStore(false);
    const $pending = createStore(false);
    const $error = createStore<string | null>(null);
    const $revision = createStore(0);

    const openAccepted = sample({
      clock: opened,
      source: { authenticated: $authenticated, isOpen: $isOpen },
      filter: ({ authenticated, isOpen }) => authenticated && !isOpen,
    });

    const dismissAccepted = sample({ clock: dismissed, filter: not($pending) });
    const reset = merge([closed, sessionChanged, dismissAccepted]);

    concurrency(mutation, { strategy: "TAKE_LATEST", abortAll: reset });

    sample({ clock: openAccepted, fn: () => true, target: $isOpen });

    sample({ clock: [openAccepted, reset], fn: () => null, target: $error });

    sample({ clock: reset, fn: () => false, target: [$isOpen, $pending] });

    sample({ clock: reset, source: $revision, fn: (revision) => revision + 1, target: $revision });

    sample({
      clock: confirmed,
      source: { authenticated: $authenticated, isOpen: $isOpen, pending: $pending, revision: $revision },
      filter: ({ authenticated, isOpen, pending }) => authenticated && isOpen && !pending,
      fn: ({ revision }) => ({ revision: revision + 1 }),
      target: requested,
    });

    sample({ clock: requested, fn: ({ revision }) => revision, target: $revision });

    sample({ clock: requested, fn: () => true, target: $pending });

    sample({ clock: requested, fn: () => null, target: $error });

    sample({ clock: requested, target: mutation.start });

    const succeeded = sample({
      clock: mutation.finished.success,
      source: { revision: $revision, authenticated: $authenticated, isOpen: $isOpen },
      filter: ({ revision, authenticated, isOpen }, { params }) =>
        authenticated && isOpen && revision === params.revision,
    });

    const failed = sample({
      clock: mutation.finished.failure,
      source: { revision: $revision, authenticated: $authenticated, isOpen: $isOpen },
      filter: ({ revision, authenticated, isOpen }, { params }) =>
        authenticated && isOpen && revision === params.revision,
      fn: (_, { error }) => toApiError(error),
    });

    const finished = sample({
      clock: mutation.finished.finally,
      source: $revision,
      filter: (revision, { params }) => revision === params.revision,
    });

    sample({ clock: finished, fn: () => false, target: $pending });

    sample({ clock: succeeded, fn: () => undefined, target: deleted });

    sample({ clock: failed, filter: isSessionError, target: unauthorized });

    sample({ clock: [deleted, unauthorized], fn: () => false, target: $isOpen });

    sample({
      clock: failed,
      filter: (error) => !isSessionError(error),
      fn: () => INTERNAL_ERROR_MESSAGE,
      target: $error,
    });

    return {
      inputs: { opened, dismissed, closed, confirmed },
      outputs: {
        $isOpen: readonly($isOpen),
        $pending: readonly($pending),
        $error: readonly($error),
        deleted: readonly(deleted),
        unauthorized: readonly(unauthorized),
      },
      __: { mutation },
    };
  },
);

export type DeleteProfileModel = ReturnType<typeof createDeleteProfileFactory>;
