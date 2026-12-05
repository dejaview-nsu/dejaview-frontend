import { useUnit } from "effector-react";
import { Camera, CircleAlert, Pencil, User, X } from "lucide-react";
import { type PointerEvent, useRef, useState } from "react";
import { Button as AriaButton } from "react-aria-components";

import { $$profileAvatar, AvatarCropDialog } from "@/features/profile-avatar";

import { $$session } from "@/entities/session";

import { Alert, Button } from "@/shared/ui";

import { PROFILE_TEXTS } from "../config";
import { formatDate } from "../lib";
import { $$userProfile, comingSoonPressed } from "../model";
import { ProfileStats } from "./profile-stats";

const ProfileAvatar = ({
  url,
  username,
  pending,
  canEdit,
  onSelect,
  onDelete,
}: {
  url: string | null;
  username: string;
  pending: boolean;
  canEdit: boolean;
  onSelect: (file: File) => void;
  onDelete: () => void;
}) => {
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const handlePointerHover = (event: PointerEvent<HTMLDivElement>, value: boolean) => {
    if (event.pointerType !== "touch") setHovered(value);
  };

  return (
    <div
      data-hovered={hovered || undefined}
      aria-busy={pending}
      onPointerEnter={(event) => handlePointerHover(event, true)}
      onPointerLeave={(event) => handlePointerHover(event, false)}
      className="group relative size-27 shrink-0 md:size-40"
    >
      <div className="size-full overflow-hidden rounded-full border-4 border-card bg-brand-gold group-data-[hovered]:border-border-default">
        {url && !failed ? (
          <img
            src={url}
            alt={PROFILE_TEXTS.avatarAlt(username)}
            className="size-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <span
            className="flex size-full items-center justify-center text-ink transition-opacity duration-200 group-data-[hovered]:opacity-0 group-has-[[data-focus-visible]]:opacity-0"
            aria-hidden="true"
          >
            <User className="size-14 md:size-20" strokeWidth={1.5} />
          </span>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,.jpg,.jpeg,.png"
        aria-label={PROFILE_TEXTS.changePhoto}
        hidden
        disabled={!canEdit || pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onSelect(file);
        }}
      />

      <AriaButton
        aria-label={PROFILE_TEXTS.changePhoto}
        isDisabled={!canEdit || pending}
        onPress={() => fileInput.current?.click()}
        className="absolute inset-1 flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-full bg-header/65 text-on-dark opacity-0 outline-link transition-opacity duration-200 group-data-[hovered]:opacity-100 data-[focus-visible]:opacity-100 data-[focus-visible]:outline-2 data-[focus-visible]:outline-offset-4"
      >
        <Camera className="size-6 md:size-8" strokeWidth={1.75} aria-hidden="true" />
        <span className="hidden text-sm leading-tight font-medium md:block">{PROFILE_TEXTS.changePhoto}</span>
      </AriaButton>

      {url && (
        <AriaButton
          aria-label={PROFILE_TEXTS.deletePhoto}
          isDisabled={!canEdit || pending}
          onPress={onDelete}
          className="absolute top-full left-1/2 flex size-11 -translate-1/2 cursor-pointer items-center justify-center rounded-full outline-link transition-opacity duration-200 data-[focus-visible]:outline-2 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-data-[hovered]:pointer-events-auto [@media(hover:hover)]:group-data-[hovered]:opacity-100 [@media(hover:hover)]:group-has-[[data-focus-visible]]:pointer-events-auto [@media(hover:hover)]:group-has-[[data-focus-visible]]:opacity-100"
        >
          <span className="flex size-8 items-center justify-center rounded-full border-2 border-border-strong bg-card text-ink md:size-11">
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </span>
        </AriaButton>
      )}
      {pending && (
        <span
          role="status"
          className="pointer-events-none absolute inset-1 flex items-center justify-center rounded-full bg-header/70 px-2 text-center text-sm text-on-dark"
        >
          Обновляем фото…
        </span>
      )}
    </div>
  );
};

const ProfileHeaderSkeleton = () => (
  <div
    role="status"
    aria-label={PROFILE_TEXTS.loadingProfile}
    className="flex flex-col gap-4 motion-safe:animate-pulse"
  >
    <div className="h-10 w-48 bg-disabled-bg md:h-14 md:w-64" />
    <div className="h-4 w-72 max-w-full bg-disabled-bg" />
    <span className="sr-only">{PROFILE_TEXTS.loadingProfile}…</span>
  </div>
);

export const ProfileHeader = () => {
  const { user, profile, status, retryPressed, showComingSoon } = useUnit({
    user: $$session.outputs.$user,
    profile: $$userProfile.outputs.$profile,
    status: $$userProfile.outputs.$status,
    retryPressed: $$userProfile.inputs.retryPressed,
    showComingSoon: comingSoonPressed,
  });

  const { url, draft, pending, canEdit, error, selectFile, removePhoto } = useUnit({
    url: $$session.outputs.$avatarUrl,
    draft: $$profileAvatar.outputs.$draft,
    pending: $$profileAvatar.outputs.$pending,
    canEdit: $$profileAvatar.outputs.$canEdit,
    error: $$profileAvatar.outputs.$error,
    selectFile: $$profileAvatar.inputs.fileSelected,
    removePhoto: $$profileAvatar.inputs.deletePressed,
  });

  const username = profile?.username ?? user?.username ?? "";

  return (
    <section className="flex flex-col">
      <div aria-hidden="true" className="h-[143px] bg-header md:h-[178px]" />

      <div className="mx-auto flex w-full max-w-[calc(var(--container-content)+4rem)] flex-col gap-3 px-4 md:gap-12 md:px-8">
        <div className="-mt-[54px] md:-mt-20">
          <ProfileAvatar
            key={`${username}:${url}`}
            url={url}
            username={username}
            pending={pending}
            canEdit={canEdit}
            onSelect={selectFile}
            onDelete={removePhoto}
          />
        </div>

        <div className="flex flex-col gap-5 md:gap-9">
          {(status === "idle" || status === "loading") && <ProfileHeaderSkeleton />}

          {status === "failed" && (
            <div role="alert" className="flex flex-wrap items-center gap-4">
              <CircleAlert className="shrink-0 text-error-text" size={24} aria-hidden="true" />
              <p className="text-base text-error-text">{PROFILE_TEXTS.profileFailed}</p>
              <Button
                variant="brand-secondary-small"
                aria-label={PROFILE_TEXTS.retryProfile}
                onPress={() => retryPressed()}
              >
                {PROFILE_TEXTS.retry}
              </Button>
            </div>
          )}

          {status === "ready" && profile && (
            <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between md:gap-8">
              <div className="flex min-w-0 flex-col gap-3 md:gap-4">
                <div className="flex min-w-0 items-center gap-2">
                  <h1
                    className="truncate font-heading text-mobile-heading-1 font-extrabold md:text-heading-1"
                    title={profile.username}
                  >
                    {profile.username}
                  </h1>
                  <AriaButton
                    aria-label={PROFILE_TEXTS.editName}
                    onPress={() => showComingSoon()}
                    className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center text-link outline-link hover:opacity-70 data-[focus-visible]:outline-2"
                  >
                    <Pencil className="size-6 md:size-7" strokeWidth={1.75} aria-hidden="true" />
                  </AriaButton>
                </div>
                <p className="flex flex-col gap-1 text-sm leading-normal text-muted md:flex-row md:gap-0">
                  <span>
                    {PROFILE_TEXTS.registeredAt}: {formatDate(profile.registered_at)}
                  </span>
                  <span aria-hidden="true" className="hidden md:inline">
                    &nbsp;·&nbsp;
                  </span>
                  <span>
                    {PROFILE_TEXTS.birthYear}: {profile.birth_year}
                  </span>
                </p>
              </div>
              <ProfileStats stats={profile.stats} />
            </div>
          )}
          {error && !draft && (
            <div data-avatar-error className="w-full max-w-[492px]">
              <Alert tone="error" className="[&>svg]:size-4.5">
                {error}
              </Alert>
            </div>
          )}
        </div>
      </div>
      <AvatarCropDialog />
    </section>
  );
};
