import { z } from "zod";

import type { MovieReview, MyReviewItem } from "../generated";
import { zSetReviewReactionBody } from "../generated/zod.gen";
import { zMovieReview } from "../reviews";
import { COMMON_ERRORS } from "./fixtures";
import { toListMovie } from "./lists";
import { findMockMovie, REVIEW_FIXTURES } from "./movies";
import { readUserRatings } from "./ratings";
import { getMockAccountId, getMockAccountUsername, hasMockSession } from "./session";
import { MOCK_STORAGE_KEYS, type MockStorage } from "./storage";
import { type MockHandler, mockResponse, wait } from "./utils";

const recordsSchema = z.array(z.object({ movieId: z.number(), review: zMovieReview }));
type StoredReview = z.infer<typeof recordsSchema>[number];

const reactionsSchema = z.array(
  z.object({ reviewId: z.number(), username: z.string(), reaction: z.enum(["like", "dislike"]) }),
);
type StoredReaction = z.infer<typeof reactionsSchema>[number];

const readReactions = (storage: MockStorage): StoredReaction[] => {
  try {
    const data = reactionsSchema.safeParse(JSON.parse(storage.get(MOCK_STORAGE_KEYS.reviewReactions) ?? "[]"));

    return data.success ? data.data : [];
  } catch {
    return [];
  }
};

const saveReactions = (storage: MockStorage, reactions: StoredReaction[]) =>
  storage.set(MOCK_STORAGE_KEYS.reviewReactions, JSON.stringify(reactions));

// Stored author and reaction usernames are account IDs. Resolve display names at the API boundary.
const presentReview = (
  storage: MockStorage,
  review: MovieReview,
  reactions: StoredReaction[],
  account: string | null,
): MovieReview => {
  const matching = reactions.filter(({ reviewId }) => reviewId === review.review_id);

  return {
    ...review,
    username: review.username === null ? null : getMockAccountUsername(storage, review.username),
    likes: review.likes + matching.filter(({ reaction }) => reaction === "like").length,
    dislikes: review.dislikes + matching.filter(({ reaction }) => reaction === "dislike").length,
    ...(account ? { my_reaction: matching.find((item) => item.username === account)?.reaction ?? null } : {}),
  };
};

const readRecords = (storage: MockStorage): StoredReview[] => {
  try {
    const data = recordsSchema.safeParse(JSON.parse(storage.get(MOCK_STORAGE_KEYS.authoredReviews) ?? "[]"));

    return data.success ? data.data : [];
  } catch {
    return [];
  }
};

const saveRecords = (storage: MockStorage, records: StoredReview[]) =>
  storage.set(MOCK_STORAGE_KEYS.authoredReviews, JSON.stringify(records));

export const anonymizeMockReviews = (storage: MockStorage, accountId: string) => {
  const records = readRecords(storage).map((entry) =>
    entry.review.username === accountId ? { ...entry, review: { ...entry.review, username: null } } : entry,
  );

  saveRecords(storage, records);
  saveReactions(
    storage,
    readReactions(storage).filter(({ username }) => username !== accountId),
  );
  storage.remove(`${MOCK_STORAGE_KEYS.authoredReviews}:rated:${encodeURIComponent(accountId)}`);
};

export const readMyReviewRecords = (storage: MockStorage) => {
  const account = getMockAccountId(storage);
  const records = readRecords(storage);
  const seedKey = `${MOCK_STORAGE_KEYS.authoredReviews}:rated:${encodeURIComponent(account)}`;

  if (storage.get(MOCK_STORAGE_KEYS.profileScenario) === "rated" && !storage.get(seedKey)) {
    const nextId = nextReviewId(records);
    // Keep the twelve reviews shown in the existing rated-profile demo accessible from its reviews tab.
    for (let index = 0; index < 12; index++) {
      const movieId = 900000 + index;
      if (!records.some((entry) => entry.movieId === movieId && entry.review.username === account)) {
        records.push({ movieId, review: { ...REVIEW_FIXTURES[index], username: account, review_id: nextId + index } });
      }
    }
    saveRecords(storage, records);
    storage.set(seedKey, "true");
  }

  return records.filter(({ review }) => review.username === account);
};

const nextReviewId = (records: StoredReview[]) =>
  records.reduce((id, { review }) => Math.max(id, review.review_id + 1), REVIEW_FIXTURES.length + 1);

const failure = (status: number, code: string, message: string, field: string | null = null) =>
  mockResponse(status, { code, message, field });

export const movieReviews: MockHandler = async ({ request, storage, delays }) => {
  await wait(delays.jsonMs, request.signal);
  const url = new URL(request.path, "http://localhost");
  const scenario = storage.get(MOCK_STORAGE_KEYS.reviewScenario);
  if (scenario === "error") return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);

  const movieId = Number(url.pathname.split("/")[2]);
  const sort = url.searchParams.get("sort") ?? "best";
  const page = Number(url.searchParams.get("page") ?? 1);
  const account = hasMockSession(storage) ? getMockAccountId(storage) : null;
  const reactions = readReactions(storage);
  const mine = account ? readMyReviewRecords(storage).find((item) => item.movieId === movieId)?.review : undefined;
  const authored = readRecords(storage)
    .filter((entry) => entry.movieId === movieId)
    .map(({ review }) => review);
  const showFixtures =
    scenario !== "empty" && storage.get(MOCK_STORAGE_KEYS.movieScenario) !== "empty" && movieId !== 1000001;
  const reviews = [...(showFixtures ? REVIEW_FIXTURES : []), ...authored]
    .filter((review) => review.review_id !== mine?.review_id)
    .map((review) => presentReview(storage, review, reactions, account))
    .sort((a, b) => {
      const newest = b.created_at.localeCompare(a.created_at) || b.review_id - a.review_id;

      if (sort === "oldest") return -newest;
      if (sort === "newest") return newest;

      return (sort === "worst" ? b.dislikes - a.dislikes : b.likes - a.likes) || newest;
    });

  return mockResponse(200, {
    reviews: reviews.slice((page - 1) * 10, page * 10),
    has_more: page * 10 < reviews.length,
    ...(mine && page === 1 ? { own_review: presentReview(storage, mine, reactions, account) } : {}),
  });
};

export const myReviews: MockHandler = async ({ request, storage, delays }) => {
  const account = getMockAccountId(storage);
  await wait(delays.jsonMs, request.signal);

  if (!hasMockSession(storage) || getMockAccountId(storage) !== account)
    return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);
  if (storage.get(MOCK_STORAGE_KEYS.reviewScenario) === "error") return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);

  const url = new URL(request.path, "http://localhost");
  const page = Number(url.searchParams.get("page") ?? 1);
  const sort = url.searchParams.get("sort") ?? "newest";
  const query = (url.searchParams.get("q") ?? "").trim().toLocaleLowerCase("ru");
  const ratings = readUserRatings(storage);
  const reactions = readReactions(storage);
  const items: MyReviewItem[] = [];

  for (const { movieId, review } of readMyReviewRecords(storage)) {
    const movie = toListMovie(movieId, storage, ratings[movieId] ?? null);

    if (movie?.title.toLocaleLowerCase("ru").includes(query))
      items.push({ movie, review: presentReview(storage, review, reactions, account) });
  }

  items.sort((a, b) => {
    const newest = b.review.created_at.localeCompare(a.review.created_at) || b.review.review_id - a.review.review_id;

    if (sort === "title_asc" || sort === "title_desc") {
      const titleOrder = a.movie.title.localeCompare(b.movie.title, "ru");
      return (sort === "title_asc" ? titleOrder : -titleOrder) || newest;
    }
    if (sort === "best" || sort === "worst") {
      const left = a.movie.average_rating;
      const right = b.movie.average_rating;
      if (left === right) return newest;
      if (left === null) return 1;
      if (right === null) return -1;
      return sort === "best" ? right - left : left - right;
    }

    return sort === "oldest" ? -newest : newest;
  });

  return mockResponse(200, { items: items.slice((page - 1) * 24, page * 24), total: items.length });
};

const fieldsSchema = zMovieReview
  .pick({ verdict: true, title: true, body: true })
  .partial()
  .extend({
    title: z.union([zMovieReview.shape.title, z.literal("")]).optional(),
  });

export const writeReview: MockHandler = async ({ request, storage, delays }) => {
  const account = getMockAccountId(storage);
  const authenticated = hasMockSession(storage);
  await wait(delays.jsonMs, request.signal);

  if (!authenticated || !hasMockSession(storage) || getMockAccountId(storage) !== account) {
    return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);
  }

  const records = readRecords(storage);
  const id = Number(request.path.split("/")[2]);
  const fields = fieldsSchema.safeParse(request.body);
  if (request.method !== "DELETE" && (!fields.success || !Object.keys(fields.data).length)) {
    return failure(400, "VALIDATION_ERROR", "Проверьте поля отзыва");
  }

  if (request.method === "POST" && fields.success) {
    const { verdict, title, body } = fields.data;
    if (!verdict || !body) return failure(400, "VALIDATION_ERROR", "Проверьте поля отзыва");
    if (!findMockMovie(id)) return failure(404, "MOVIE_NOT_FOUND", "Фильм не найден");
    if (records.some((entry) => entry.movieId === id && entry.review.username === account)) {
      return failure(409, "REVIEW_ALREADY_EXISTS", "Вы уже оставили отзыв");
    }

    const review: MovieReview = {
      review_id: nextReviewId(records),
      username: account,
      created_at: new Date().toISOString(),
      is_edited: false,
      verdict,
      title: title || null,
      body,
      likes: 0,
      dislikes: 0,
    };
    saveRecords(storage, [...records, { movieId: id, review }]);
    return mockResponse(201, { ...review, username: getMockAccountUsername(storage, account) });
  }

  const entry = records.find(({ review }) => review.review_id === id);
  if (!entry && !REVIEW_FIXTURES.some((review) => review.review_id === id)) {
    return failure(404, "REVIEW_NOT_FOUND", "Отзыв не найден");
  }
  if (!entry || entry.review.username !== account)
    return failure(403, "REVIEW_NOT_OWNER", "Это отзыв другого пользователя");

  if (request.method === "DELETE") {
    saveRecords(
      storage,
      records.filter((record) => record !== entry),
    );
    saveReactions(
      storage,
      readReactions(storage).filter(({ reviewId }) => reviewId !== id),
    );
    return mockResponse(204);
  }

  if (!fields.success) return failure(400, "VALIDATION_ERROR", "Проверьте поля отзыва");
  const review = { ...entry.review, ...fields.data, is_edited: true };
  review.title ||= null;
  entry.review = review;
  saveRecords(storage, records);

  return mockResponse(200, presentReview(storage, review, readReactions(storage), account));
};

export const writeReviewReaction: MockHandler = async ({ request, storage, delays }) => {
  const account = getMockAccountId(storage);
  const authenticated = hasMockSession(storage);
  await wait(delays.jsonMs, request.signal);

  if (!authenticated || !hasMockSession(storage) || getMockAccountId(storage) !== account) {
    return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);
  }
  if (storage.get(MOCK_STORAGE_KEYS.reviewScenario) === "error") return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);

  const reviewId = Number(request.path.split("/")[2]);
  const review =
    readRecords(storage).find((entry) => entry.review.review_id === reviewId)?.review ??
    REVIEW_FIXTURES.find((entry) => entry.review_id === reviewId);

  if (!review) return failure(404, "REVIEW_NOT_FOUND", "Отзыв не найден");
  if (review.username === account) return failure(403, "REVIEW_REACTION_FORBIDDEN", "Нельзя оценить свой отзыв");

  const reactions = readReactions(storage).filter((entry) => entry.reviewId !== reviewId || entry.username !== account);

  if (request.method === "PUT") {
    const fields = zSetReviewReactionBody.safeParse(request.body);

    if (!fields.success) return failure(400, "INVALID_PARAMETER", "Некорректная реакция", "reaction");

    reactions.push({ reviewId, username: account, reaction: fields.data.reaction });
  }

  saveReactions(storage, reactions);

  return mockResponse(204);
};
