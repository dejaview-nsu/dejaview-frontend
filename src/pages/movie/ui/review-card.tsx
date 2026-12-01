import { useUnit } from "effector-react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { type ReactNode } from "react";

import { $$session } from "@/entities/session";

import { type MovieReview } from "@/shared/api";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui";

import { reactionScore, reviewDate } from "../lib/format";

const VERDICTS = {
  positive: { text: "Положительно", className: "bg-success-bg text-success-text" },
  neutral: { text: "Нейтрально", className: "bg-warning-bg text-warning-text" },
  negative: { text: "Негативно", className: "bg-error-bg text-error-text" },
};

export const ReviewCard = ({
  review,
  isOwn = false,
  children,
}: {
  review: MovieReview;
  isOwn?: boolean;
  children?: ReactNode;
}) => {
  const { status, loginPressed } = useUnit({
    status: $$session.outputs.$status,
    loginPressed: $$session.inputs.loginPressed,
  });
  const verdict = VERDICTS[review.verdict];

  return (
    <article className="flex min-w-0 flex-col gap-1 border border-border-strong bg-card p-5 shadow-hard md:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 font-heading text-xl font-bold break-words">
              {review.username ?? "Удалённый пользователь"}
            </p>
            {isOwn && <span className="rounded bg-warning-bg px-2 py-1 text-sm text-warning-text">Ваш отзыв</span>}
          </div>
          <p className="text-xs leading-relaxed text-muted">
            <time dateTime={review.created_at}>{reviewDate(review.created_at)}</time>
            {review.is_edited && " · Редактирован"}
          </p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded px-2 py-1 text-sm", verdict.className)}>
          {review.verdict === "positive" && <ThumbsUp size={20} strokeWidth={1.5} aria-hidden="true" />}
          {review.verdict === "negative" && <ThumbsDown size={20} strokeWidth={1.5} aria-hidden="true" />}
          {verdict.text}
        </span>
      </div>

      {review.title && (
        <h3 className="font-heading text-mobile-heading-3 font-bold break-words md:text-heading-3">{review.title}</h3>
      )}
      <p className="max-w-[50rem] text-sm leading-relaxed break-words whitespace-pre-wrap md:text-base">
        {review.body}
      </p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-divider pt-3">
        {children && <div className="flex flex-wrap items-center gap-4">{children}</div>}
        <div className="ml-auto flex items-center gap-5">
          <Button
            variant="brand-control"
            className="min-h-11 gap-1.5 px-1 hover:text-link"
            isDisabled={isOwn || status !== "guest"}
            onPress={() => loginPressed()}
            aria-label={`Полезный отзыв, положительных реакций: ${review.likes}`}
          >
            <ThumbsUp size={18} strokeWidth={1.5} aria-hidden="true" /> {review.likes}
          </Button>
          <span className="font-label font-semibold" aria-label={`Сумма реакций: ${reactionScore(review)}`}>
            {reactionScore(review)}
          </span>
          <Button
            variant="brand-control"
            className="min-h-11 gap-1.5 px-1 hover:text-link"
            isDisabled={isOwn || status !== "guest"}
            onPress={() => loginPressed()}
            aria-label={`Неполезный отзыв, отрицательных реакций: ${review.dislikes}`}
          >
            <ThumbsDown size={18} strokeWidth={1.5} aria-hidden="true" /> {review.dislikes}
          </Button>
        </div>
      </div>
    </article>
  );
};
