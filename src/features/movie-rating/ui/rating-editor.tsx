import { useUnit } from "effector-react";
import { Star } from "lucide-react";
import { useState } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";

import { cn } from "@/shared/lib/cn";
import { formatRating } from "@/shared/lib/format";
import { Alert, Button } from "@/shared/ui";

import { $$movieRating } from "../model/editor";

const scores = Array.from({ length: 10 }, (_, index) => index + 1);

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
  const [preview, setPreview] = useState<number | null>(null);

  const personal = rating?.state.user_rating ?? null;
  const average = rating?.movie.average_rating ?? null;
  const displayed = preview ?? personal ?? average;
  const canRate = rating !== null && !loading && !saving && !needsRead;

  return (
    <ModalOverlay
      isOpen={target !== null}
      isDismissable
      onOpenChange={(open) => {
        if (!open) {
          setPreview(null);
          close();
        }
      }}
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-header/60 p-4 font-body"
    >
      <Modal className="w-full max-w-lg border-2 border-border-strong bg-card text-ink shadow-hard-xl outline-none">
        <Dialog className="flex flex-col gap-5 p-4 outline-none sm:p-6">
          <div className="flex flex-col gap-2">
            <Heading slot="title" className="font-heading text-mobile-heading-2 font-bold">
              Оценка фильма
            </Heading>
            <p className="wrap-anywhere">{target?.title}</p>
          </div>

          {error && <Alert tone="error">{error}</Alert>}
          {(loading || saving) && <p role="status">{saving ? "Обновляем оценку…" : "Загружаем оценки…"}</p>}

          {rating && (
            <div className="flex flex-col gap-3">
              <p aria-live="polite">
                Общая оценка: {formatRating(average)} · Количество оценок: {rating.movie.ratings_count}
                {personal !== null && <span className="block">Ваша оценка: {personal}</span>}
              </p>
              <div role="group" aria-label="Шкала оценки от 1 до 10" className="grid grid-cols-5 gap-1 sm:grid-cols-10">
                {scores.map((score) => (
                  <Button
                    key={score}
                    variant="brand-control"
                    className={cn(
                      "min-h-11 border border-border-strong focus-visible:ring-inset",
                      displayed !== null && score <= Math.round(displayed)
                        ? "bg-brand-brown text-brand-gold"
                        : "bg-page text-ink",
                    )}
                    aria-label={`Оценка ${score} из 10`}
                    aria-pressed={personal === score}
                    isDisabled={!canRate}
                    onHoverStart={() => setPreview(score)}
                    onHoverEnd={() => setPreview(null)}
                    onPress={() => {
                      setPreview(null);
                      select(score);
                    }}
                  >
                    {score}
                  </Button>
                ))}
              </div>
              {personal !== null && (
                <Button variant="brand-danger" isDisabled={!canRate} onPress={() => select(null)}>
                  Удалить оценку
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            {error && (rating === null || needsRead) && (
              <Button variant="brand" isDisabled={loading || saving} onPress={() => retry()}>
                Повторить загрузку
              </Button>
            )}
            <Button
              variant="brand-secondary"
              onPress={() => {
                setPreview(null);
                close();
              }}
            >
              Закрыть
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

export const MovieRatingButton = ({
  movieId,
  title,
  score,
}: {
  movieId: number;
  title: string;
  score: number | null;
}) => {
  const open = useUnit($$movieRating.inputs.opened);
  const label = score === null ? "Оценить" : "Изменить";

  return (
    <Button
      variant="brand-control"
      className="min-h-11 w-full border-2 border-border-strong bg-card px-2 text-ink hover:bg-hover"
      aria-label={score === null ? `Оценить фильм «${title}»` : `Изменить оценку фильма «${title}»`}
      onPress={() => open({ movieId: String(movieId), title })}
    >
      <Star size={16} aria-hidden="true" />
      {label}
    </Button>
  );
};
