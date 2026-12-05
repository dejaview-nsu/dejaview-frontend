import { useUnit } from "effector-react";
import { Star, X } from "lucide-react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";

import { MoviePoster } from "@/entities/movie";

import { Alert, Button } from "@/shared/ui";

import { $$movieRating } from "../model/editor";
import { MovieRatingScale } from "./rating-scale";
import { MovieRatingSummary } from "./rating-summary";

export const MovieRatingEditor = () => {
  const { target, rating, error, loading, saving, needsRead, close, retry, select } = useUnit({
    target: $$movieRating.outputs.$target,
    rating: $$movieRating.outputs.$rating,
    error: $$movieRating.outputs.$error,
    loading: $$movieRating.outputs.$loading,
    saving: $$movieRating.outputs.$saving,
    needsRead: $$movieRating.outputs.$needsRead,
    close: $$movieRating.inputs.closed,
    retry: $$movieRating.inputs.retried,
    select: $$movieRating.inputs.scoreSelected,
  });
  const personal = rating ? rating.state.user_rating : (target?.score ?? null);
  const { movie } = rating ?? {};

  return (
    <ModalOverlay
      isOpen={target !== null}
      isDismissable
      onOpenChange={(open) => {
        if (!open) close();
      }}
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-header/60 p-4 font-body"
    >
      <Modal className="w-full max-w-140 border-2 border-border-strong bg-card text-ink shadow-hard-xl outline-none">
        <Dialog className="flex flex-col gap-5 p-4 outline-none sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <Heading slot="title" className="font-heading text-mobile-heading-2 font-bold">
              {personal === null ? "Оценить фильм" : "Изменить оценку фильма"}
            </Heading>
            <Button
              variant="brand-control"
              className="size-11 shrink-0 text-ink hover:text-link"
              aria-label="Закрыть"
              onPress={() => close()}
            >
              <X size={20} aria-hidden="true" />
            </Button>
          </div>

          <div className="flex items-center gap-4 border-b-2 border-dashed border-divider pb-5">
            {movie && (
              <div className="w-18 shrink-0">
                <MoviePoster url={movie.poster_url} title={movie.title} variant="thumbnail" />
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-2">
              <p className="wrap-anywhere font-heading text-mobile-heading-3 font-bold">{target?.title}</p>
              {movie && (
                <>
                  <p className="wrap-anywhere text-sm text-muted">
                    {[movie.original_title, movie.year].filter((value) => value !== null).join(", ")}
                  </p>
                  <MovieRatingSummary average={movie.average_rating} count={movie.ratings_count} compact />
                </>
              )}
            </div>
          </div>

          {error && <Alert tone="error">{error}</Alert>}
          {loading && <p role="status">Загружаем оценки…</p>}
          {movie && (
            <MovieRatingScale
              key={movie.movie_id}
              personal={personal}
              average={movie.average_rating}
              pending={saving}
              disabled={loading || needsRead}
              onSelect={select}
            />
          )}

          {error && (rating === null || needsRead) && (
            <Button variant="brand" className="self-end" isDisabled={loading || saving} onPress={() => retry()}>
              Повторить загрузку
            </Button>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

export const MovieRatingButton = ({
  movieId,
  title,
  score,
  showIcon = true,
}: {
  movieId: number;
  title: string;
  score: number | null;
  showIcon?: boolean;
}) => {
  const open = useUnit($$movieRating.inputs.opened);
  const label = score === null ? "Оценить" : "Изменить";

  return (
    <Button
      variant="brand-control"
      className="min-h-11 w-full border-2 border-border-strong bg-card px-2 text-ink hover:bg-hover"
      aria-label={score === null ? `Оценить фильм «${title}»` : `Изменить оценку фильма «${title}»`}
      onPress={() => open({ movieId: String(movieId), title, score })}
    >
      {showIcon && <Star size={16} aria-hidden="true" />}
      {label}
    </Button>
  );
};
