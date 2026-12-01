import { Link } from "@effector/router-react";
import { useUnit } from "effector-react";
import { Pencil, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";

import { ReviewEditor } from "@/features/review-editor";

import { MoviePoster } from "@/entities/movie";

import { type MyReviewItem } from "@/shared/api";
import { cn } from "@/shared/lib/cn";
import { routes } from "@/shared/routes";
import { Button } from "@/shared/ui";

import { PROFILE_TEXTS } from "../config";
import { formatDate } from "../lib";
import { $$profileReviewEditor, $$profileReviews } from "../model";
import { CollectionSection } from "./collection-section";

const verdicts = {
  positive: { label: "Положительно", style: "bg-success-bg text-success-text" },
  neutral: { label: "Нейтрально", style: "bg-warning-bg text-warning-text" },
  negative: { label: "Негативно", style: "bg-error-bg text-error-text" },
};

const ProfileReviewCard = ({ item: { movie, review } }: { item: MyReviewItem }) => {
  const { edit, remove, pending } = useUnit({
    edit: $$profileReviewEditor.inputs.editOpened,
    remove: $$profileReviewEditor.inputs.deleteOpened,
    pending: $$profileReviewEditor.outputs.$pending,
  });
  const params = { movieId: String(movie.movie_id) };
  const existing = { movieId: movie.movie_id, review };
  const verdict = verdicts[review.verdict];

  return (
    <article className="relative grid min-w-0 grid-cols-[5.5rem_1fr] items-start gap-4 border-2 border-border-strong bg-card p-4 shadow-hard md:grid-cols-[7.5rem_1fr] md:gap-6 md:p-6">
      <div aria-hidden="true">
        <MoviePoster key={movie.poster_url} url={movie.poster_url} title={movie.title} variant="tile" />
      </div>
      <div className="flex min-w-0 flex-col items-start gap-2">
        <h3 className="font-heading text-lg font-bold md:text-2xl">
          <Link
            to={routes.movie}
            params={params}
            query={{}}
            className="break-words outline-link after:absolute after:inset-0 hover:underline focus-visible:outline-2"
          >
            {movie.title}
          </Link>
        </h3>
        <span className={cn("px-2 py-1 text-sm font-semibold", verdict.style)}>{verdict.label}</span>
        <p className="text-sm text-muted">
          <time dateTime={review.created_at}>{formatDate(review.created_at)}</time>
          {review.is_edited && " · Редактирован"}
        </p>
      </div>
      <div className="col-span-2 flex min-w-0 flex-col gap-3 md:col-span-1 md:col-start-2">
        {review.title && <h4 className="font-heading text-lg font-bold wrap-anywhere">{review.title}</h4>}
        <p className="text-base leading-relaxed wrap-anywhere whitespace-pre-wrap">{review.body}</p>
        <dl aria-label="Реакции на отзыв" className="flex items-center gap-4 text-sm text-muted">
          <div className="flex items-center gap-1.5">
            <dt>
              <ThumbsUp size={16} aria-hidden="true" />
              <span className="sr-only">Положительных реакций</span>
            </dt>
            <dd>{review.likes}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt>
              <ThumbsDown size={16} aria-hidden="true" />
              <span className="sr-only">Отрицательных реакций</span>
            </dt>
            <dd>{review.dislikes}</dd>
          </div>
        </dl>
        <div className="relative z-1 flex flex-wrap gap-2 self-start">
          <Button variant="brand-secondary-small" isDisabled={pending} onPress={() => edit(existing)}>
            <Pencil size={16} aria-hidden="true" /> Редактировать
          </Button>
          <Button variant="brand-danger" isDisabled={pending} onPress={() => remove(existing)}>
            <Trash2 size={16} aria-hidden="true" /> Удалить
          </Button>
        </div>
      </div>
    </article>
  );
};

export const ReviewsContent = () => {
  const { items, query, status, fullTotal, refreshFailed, retry } = useUnit({
    items: $$profileReviews.outputs.$items,
    query: $$profileReviews.outputs.$query,
    status: $$profileReviews.outputs.$status,
    fullTotal: $$profileReviews.outputs.$fullTotal,
    refreshFailed: $$profileReviews.outputs.$refreshFailed,
    retry: $$profileReviews.inputs.retryPressed,
  });

  return (
    <CollectionSection model={$$profileReviews}>
      <ReviewEditor model={$$profileReviewEditor} />
      {(status === "loading" || status === "idle") && (
        <p role="status" className="py-8 text-muted">
          Загружаем отзывы…
        </p>
      )}
      {(status === "failed" || refreshFailed) && (
        <div role="alert" className="flex flex-wrap items-center gap-4 py-4">
          <p>Не удалось загрузить отзывы</p>
          <Button variant="brand-secondary-small" onPress={() => retry()}>
            {PROFILE_TEXTS.retry}
          </Button>
        </div>
      )}
      {status === "ready" && items.length === 0 && (
        <h2 className="py-12 text-center font-heading text-mobile-heading-2 font-bold">
          {query?.q && fullTotal !== 0 ? "Ничего не найдено" : PROFILE_TEXTS.emptyTitle}
        </h2>
      )}
      {status === "ready" && items.length > 0 && (
        <ul aria-label="Мои отзывы" className="flex flex-col gap-5">
          {items.map((item) => (
            <li key={item.review.review_id}>
              <ProfileReviewCard item={item} />
            </li>
          ))}
        </ul>
      )}
    </CollectionSection>
  );
};
