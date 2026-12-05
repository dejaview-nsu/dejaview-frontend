import { useUnit } from "effector-react";

import { $$movieRating, MovieRatingScale, MovieRatingSummary } from "@/features/movie-rating";

import { $$session } from "@/entities/session";

import { type MovieCard } from "@/shared/api";
import { Alert, Button } from "@/shared/ui";

import { $$movieLists, $ratingFailure, ratingSelected, ratingSyncRetried } from "../model/page";

export const MovieRating = ({ movie }: { movie: MovieCard }) => {
  const { status, viewer, pendingMovies, failure, select, retry } = useUnit({
    status: $$session.outputs.$status,
    viewer: $$movieLists.outputs.$state,
    pendingMovies: $$movieRating.outputs.$pendingMovieIds,
    failure: $ratingFailure,
    select: ratingSelected,
    retry: ratingSyncRetried,
  });
  const pending = pendingMovies.includes(String(movie.movie_id));

  return (
    <section aria-label="Оценка фильма" className="@container border-y-2 border-dashed border-divider py-5">
      <div className="flex flex-col items-start gap-5 @min-[46rem]:flex-row @min-[46rem]:items-center @min-[46rem]:gap-6">
        <MovieRatingSummary average={movie.average_rating} count={movie.ratings_count} />
        <div className="w-full min-w-0 max-w-126 flex-1">
          <MovieRatingScale
            personal={viewer.membership?.user_rating ?? null}
            average={movie.average_rating}
            pending={pending}
            disabled={status === "unknown" || (viewer.authenticated && !viewer.membership) || Boolean(failure?.sync)}
            onSelect={select}
          />
        </div>
      </div>

      {viewer.authenticated && viewer.status === "failed" && (
        <p className="mt-3 text-sm text-muted">Ваша оценка недоступна, пока не загружены данные пользователя.</p>
      )}
      {failure && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Alert tone="error">{failure.message}</Alert>
          {failure.sync && (
            <Button variant="brand-link" isDisabled={pending} onPress={() => retry()}>
              Повторить загрузку оценки
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
