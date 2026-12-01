import { useUnit } from "effector-react";
import { MessageCircle, Pencil, Trash2 } from "lucide-react";

import { ReviewEditor } from "@/features/review-editor";

import { cn } from "@/shared/lib";
import { Button, Select } from "@/shared/ui";

import { type ReviewSort } from "../api/request";
import { $$movie, $$reviewActions } from "../model/page";
import { ReviewCard } from "./review-card";

const SORT_OPTIONS: { value: ReviewSort; label: string }[] = [
  { value: "best", label: "Сначала лучшие" },
  { value: "worst", label: "Сначала худшие" },
  { value: "newest", label: "Самые новые" },
  { value: "oldest", label: "Самые старые" },
];

export const MovieReviews = () => {
  const { reviews, hasMore, pending, error, sort, sortChanged, morePressed, retryPressed } = useUnit({
    reviews: $$movie.$$reviews.outputs.$reviews,
    hasMore: $$movie.$$reviews.outputs.$hasMore,
    pending: $$movie.$$reviews.outputs.$pending,
    error: $$movie.$$reviews.outputs.$error,
    sort: $$movie.$$reviews.outputs.$sort,
    sortChanged: $$movie.$$reviews.inputs.sortChanged,
    morePressed: $$movie.$$reviews.inputs.morePressed,
    retryPressed: $$movie.$$reviews.inputs.retryPressed,
  });

  const { ownReview, mode, canAdd, canEdit, add, edit, remove } = useUnit({
    ownReview: $$movie.$$reviews.outputs.$ownReview,
    mode: $$reviewActions.$$editor.outputs.$mode,
    canAdd: $$reviewActions.outputs.$canAdd,
    canEdit: $$reviewActions.outputs.$canEdit,
    add: $$reviewActions.inputs.addPressed,
    edit: $$reviewActions.inputs.editPressed,
    remove: $$reviewActions.inputs.deletePressed,
  });

  return (
    <>
      {(canAdd || mode === "create") && (
        <section aria-labelledby="movie-own-review-title" className="border-t-2 border-dashed border-divider pt-8">
          <div className={cn("flex flex-col gap-2", mode === "create" && "mx-auto w-full max-w-195")}>
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div className="flex flex-col gap-2">
                <h2
                  id="movie-own-review-title"
                  className="font-heading text-mobile-heading-2 font-bold md:text-heading-2"
                >
                  Ваш отзыв
                </h2>
                {canAdd && (
                  <p className="text-sm leading-relaxed text-muted">Поделитесь своими впечатлениями о фильме</p>
                )}
              </div>
              {canAdd && (
                <Button variant="brand-secondary" onPress={() => add()}>
                  <MessageCircle size={20} aria-hidden="true" /> Написать отзыв
                </Button>
              )}
            </div>

            {mode === "create" && <ReviewEditor model={$$reviewActions.$$editor} />}
          </div>
        </section>
      )}

      <section
        aria-labelledby="movie-reviews-title"
        className="flex flex-col gap-6 border-t-2 border-dashed border-divider pt-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="movie-reviews-title" className="font-heading text-mobile-heading-2 font-bold md:text-heading-2">
            Отзывы
          </h2>
          {(ownReview || reviews.length > 0 || pending || error) && (
            <Select label="Сортировать по:" value={sort} options={SORT_OPTIONS} onChange={sortChanged} />
          )}
        </div>

        <div aria-busy={pending} className="flex flex-col gap-5">
          {ownReview && (
            <ReviewCard review={ownReview} isOwn>
              {canEdit && (
                <>
                  <Button variant="brand-link" onPress={() => edit()}>
                    <Pencil size={20} aria-hidden="true" /> Редактировать
                  </Button>
                  <Button
                    variant="brand-control"
                    className="min-h-11 text-error-text hover:underline"
                    onPress={() => remove()}
                  >
                    <Trash2 size={20} aria-hidden="true" /> Удалить
                  </Button>
                </>
              )}
            </ReviewCard>
          )}

          {reviews.map((review) => (
            <ReviewCard key={review.review_id} review={review} />
          ))}

          {pending && (
            <p role="status" className="py-6 text-center text-muted">
              Загружаем отзывы…
            </p>
          )}
          {!pending && !error && !ownReview && reviews.length === 0 && (
            <p className="text-base text-muted">Пока никто не оставил отзыв</p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 border border-warning-text bg-warning-bg p-4 text-warning-text"
          >
            <p>Не удалось загрузить отзывы. Попробуйте ещё раз.</p>
            <Button variant="brand-secondary-small" onPress={() => retryPressed()}>
              Повторить загрузку отзывов
            </Button>
          </div>
        )}
        {hasMore && !error && (
          <Button
            variant="brand-secondary"
            className="w-full sm:self-center sm:w-auto"
            isDisabled={pending}
            onPress={() => morePressed()}
          >
            Ещё отзывы
          </Button>
        )}
      </section>

      {(mode === "edit" || mode === "delete") && <ReviewEditor model={$$reviewActions.$$editor} />}
    </>
  );
};
