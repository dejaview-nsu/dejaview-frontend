import { Star } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { formatRating } from "@/shared/lib/format";

const ratingPlural = new Intl.PluralRules("ru");
const words = { one: "оценка", few: "оценки", many: "оценок", other: "оценки" } as const;

export const MovieRatingSummary = ({
  average,
  count,
  compact = false,
}: {
  average: number | null;
  count: number;
  compact?: boolean;
}) => {
  const value = formatRating(average);
  const countText = count === 0 ? "Нет оценок" : `${count} ${words[ratingPlural.select(count) as keyof typeof words]}`;

  return (
    <div className="flex shrink-0 items-center gap-3" aria-live="polite">
      <span className="sr-only">
        Общая оценка: {value} · Количество оценок: {count}
      </span>
      <Star className={cn("shrink-0 text-brand-gold", compact ? "size-5" : "size-7")} aria-hidden="true" />
      <span aria-hidden="true" className={compact ? "text-lg font-bold" : "font-heading text-3xl font-extrabold"}>
        {value}
      </span>
      <p className="text-sm leading-snug text-muted" aria-hidden="true">
        {compact ? "Общая оценка" : "Оценка DejaView"}
        <span className="block">{countText}</span>
      </p>
    </div>
  );
};
