import { useUnit } from "effector-react";
import { Check } from "lucide-react";

import { cn } from "@/shared/lib";
import { Button, buttonVariants } from "@/shared/ui";

import { $$movieLists } from "../model/page";

const movieLists = [
  { list: "want_to_watch", label: "Хочу посмотреть" },
  { list: "watched", label: "Просмотрено" },
] as const;

export const MovieActions = () => {
  const { lists, togglePressed, retryPressed } = useUnit({
    lists: $$movieLists.outputs.$state,
    togglePressed: $$movieLists.inputs.togglePressed,
    retryPressed: $$movieLists.inputs.retryPressed,
  });
  return (
    <div className="flex flex-col gap-4">
      <fieldset
        aria-label="Мои списки"
        aria-busy={lists.pending || lists.status === "loading"}
        disabled={!lists.canToggle}
        className="flex flex-wrap gap-3 transition-opacity duration-150 disabled:opacity-50 motion-reduce:transition-none"
      >
        {movieLists.map(({ list, label }) => (
          <label
            key={list}
            className={cn(
              buttonVariants({ variant: "brand-secondary" }),
              "has-disabled:pointer-events-none has-disabled:cursor-default has-focus-visible:ring-2 has-focus-visible:ring-link has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-card",
            )}
          >
            <input
              type="checkbox"
              checked={lists.membership?.[list] ?? false}
              onChange={() => togglePressed(list)}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={cn(
                "flex size-5 shrink-0 items-center justify-center border-2 border-border-strong",
                lists.membership?.[list] && "bg-brand-brown text-brand-gold",
              )}
            >
              {lists.membership?.[list] && <Check size={16} strokeWidth={3} />}
            </span>
            {label}
          </label>
        ))}
      </fieldset>

      {lists.error && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-error-text">
            {lists.error}
          </p>
          <Button
            variant="brand-link"
            aria-label="Повторить действие со списками"
            isDisabled={lists.pending || lists.status === "loading"}
            onPress={() => retryPressed()}
          >
            Повторить
          </Button>
        </div>
      )}
    </div>
  );
};
