import { useState } from "react";
import { Button as AriaButton } from "react-aria-components";

import { cn } from "@/shared/lib/cn";
import { formatRating } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

const scores = Array.from({ length: 10 }, (_, index) => index + 1);
const averageStops = [
  "",
  "from-10% to-10%",
  "from-20% to-20%",
  "from-30% to-30%",
  "from-40% to-40%",
  "from-50% to-50%",
  "from-60% to-60%",
  "from-70% to-70%",
  "from-80% to-80%",
  "from-90% to-90%",
];

type Props = {
  personal: number | null;
  average: number | null;
  pending?: boolean;
  disabled?: boolean;
  onSelect: (score: number | null) => void;
};

export const MovieRatingScale = ({ personal, average, pending = false, disabled = false, onSelect }: Props) => {
  const [preview, setPreview] = useState<number | null>(null);
  const displayed = preview ?? personal ?? average;
  const isPersonal = preview !== null || personal !== null;
  const whole = Math.floor(displayed ?? 0);
  const fraction = Math.round(((displayed ?? 0) - whole) * 10);

  return (
    <div className="@container flex min-w-0 flex-col gap-2" aria-busy={pending}>
      <div className="flex items-center justify-between gap-2">
        <p className="font-label text-sm font-semibold tracking-widest uppercase">
          {isPersonal ? "Ваша оценка" : average === null ? "Оценить фильм" : "Средняя оценка"}
        </p>
        <p className="shrink-0 text-sm font-semibold text-link" aria-live="polite">
          {displayed === null ? "—" : `${isPersonal ? displayed : formatRating(displayed)} / 10`}
        </p>
        {personal !== null && <span className="sr-only">Ваша оценка: {personal}</span>}
      </div>

      <div
        role="group"
        aria-label="Шкала оценки от 1 до 10"
        className="grid grid-cols-5 gap-x-1 bg-brand-brown px-1 @min-[29rem]:grid-cols-10"
      >
        {scores.map((score) => (
          <div
            key={score}
            className="flex min-w-0 flex-col items-center gap-1 py-1.5 before:h-1.5 before:w-3.5 before:rounded-xs before:bg-card before:content-[''] after:h-1.5 after:w-3.5 after:rounded-xs after:bg-card after:content-['']"
          >
            <Button
              variant="brand-control"
              className={cn(
                "min-h-11 w-full min-w-0 border border-header px-0 text-lg focus-visible:ring-inset @min-[29rem]:min-h-9",
                score <= whole
                  ? isPersonal
                    ? "bg-brand-gold text-ink"
                    : "bg-disabled-text text-ink"
                  : "bg-card text-ink",
                !isPersonal &&
                  fraction > 0 &&
                  score === whole + 1 &&
                  cn("bg-linear-to-r from-disabled-text to-card", averageStops[fraction]),
                (preview ?? personal) === score && "inset-ring-2 inset-ring-header",
              )}
              aria-label={`Оценка ${score} из 10`}
              aria-pressed={personal === score}
              isDisabled={disabled || pending}
              onHoverStart={() => setPreview(score)}
              onHoverEnd={() => setPreview(null)}
              onPress={() => {
                setPreview(null);
                onSelect(score);
              }}
            >
              {score}
            </Button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-muted">
          {pending
            ? "Обновляем оценку…"
            : personal === null
              ? "Нажмите на кадр, чтобы поставить оценку"
              : "Нажмите на кадр, чтобы изменить оценку"}
        </p>
        {personal !== null && (
          <AriaButton
            className="min-h-11 cursor-pointer text-sm font-semibold text-link underline outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:cursor-default disabled:text-muted @min-[29rem]:min-h-8"
            isDisabled={disabled || pending}
            onPress={() => onSelect(null)}
          >
            Удалить оценку
          </AriaButton>
        )}
      </div>
    </div>
  );
};
