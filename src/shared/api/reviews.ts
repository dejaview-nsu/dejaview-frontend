import { z } from "zod";

import type {
  CreateReviewRequest,
  ListMyReviewsData,
  MovieReview,
  SetReviewReactionData,
  UpdateReviewRequest,
} from "./generated";
import {
  zMovieReviewsPage as generatedMovieReviews,
  zMyReviewsPage as generatedMyReviews,
  zMovieReview as generatedReview,
  zMyReviewItem,
} from "./generated/zod.gen";
import { sendApiRequest, zNoContent } from "./request";

// OpenAPI string lengths count Unicode code points. Zod's generated min/max use UTF-16 code units.
const reviewText = (min: number, max: number) =>
  z.string().refine((value) => {
    const length = Array.from(value).length;

    return !value.includes("\u0000") && length >= min && length <= max;
  });

export const zMovieReview = generatedReview.extend({
  title: reviewText(1, 150).nullable(),
  body: reviewText(300, 10_000),
});

export const zMovieReviewsPage = generatedMovieReviews.extend({
  reviews: z.array(zMovieReview).max(10),
  own_review: zMovieReview.optional(),
});

const zMyReviewsPage = generatedMyReviews.extend({
  items: z.array(zMyReviewItem.extend({ review: zMovieReview })).max(24),
});

export type ReviewPayload = CreateReviewRequest & Pick<MovieReview, "body" | "verdict">;
export type ReviewReaction = SetReviewReactionData["body"]["reaction"];
type MyReviewsSort = NonNullable<NonNullable<ListMyReviewsData["query"]>["sort"]>;

export const createMovieReview = ({
  movieId,
  payload,
  signal,
}: {
  movieId: number;
  payload: ReviewPayload;
  signal: AbortSignal;
}) =>
  sendApiRequest({ method: "POST", path: `/movies/${movieId}/reviews`, body: payload, schema: zMovieReview, signal });

export const updateMovieReview = ({
  reviewId,
  payload,
  signal,
}: {
  reviewId: number;
  payload: UpdateReviewRequest;
  signal: AbortSignal;
}) => sendApiRequest({ method: "PATCH", path: `/reviews/${reviewId}`, body: payload, schema: zMovieReview, signal });

export const deleteMovieReview = ({ reviewId, signal }: { reviewId: number; signal: AbortSignal }) =>
  sendApiRequest({ method: "DELETE", path: `/reviews/${reviewId}`, schema: zNoContent, signal });

export const setReviewReaction = ({
  reviewId,
  reaction,
  signal,
}: {
  reviewId: number;
  reaction: ReviewReaction;
  signal: AbortSignal;
}) =>
  sendApiRequest({
    method: "PUT",
    path: `/reviews/${reviewId}/reaction`,
    body: { reaction },
    schema: zNoContent,
    signal,
  });

export const deleteReviewReaction = ({ reviewId, signal }: { reviewId: number; signal: AbortSignal }) =>
  sendApiRequest({ method: "DELETE", path: `/reviews/${reviewId}/reaction`, schema: zNoContent, signal });

export const getMyReviews = ({
  page,
  sort,
  query,
  signal,
}: {
  page: number;
  sort: MyReviewsSort;
  query: string;
  signal: AbortSignal;
}) => {
  const params = new URLSearchParams({ sort, page: String(page) });

  if (query) params.set("q", query);

  return sendApiRequest({ method: "GET", path: `/users/me/reviews?${params}`, schema: zMyReviewsPage, signal });
};
