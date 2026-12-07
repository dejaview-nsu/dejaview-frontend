import { z } from "zod";

import { getMockUsername } from "./session";
import { MOCK_STORAGE_KEYS, type MockStorage } from "./storage";

export const ratingScore = z.number().int().min(1).max(10);

const storedRating = z.union([
  ratingScore.transform((score) => ({ score, createdAt: 0 })),
  z.object({ score: ratingScore, createdAt: z.number().int().nonnegative() }),
]);

const storedRatings = z.record(z.string(), z.record(z.string(), storedRating));

const readRatings = (storage: MockStorage) => {
  try {
    return storedRatings.parse(JSON.parse(storage.get(MOCK_STORAGE_KEYS.ratings) ?? "{}"));
  } catch {
    return {};
  }
};

export const readUserRatingRecords = (storage: MockStorage) => readRatings(storage)[getMockUsername(storage)] ?? {};

export const readUserRatings = (storage: MockStorage): Record<string, number> =>
  Object.fromEntries(Object.entries(readUserRatingRecords(storage)).map(([id, rating]) => [id, rating.score]));

export const saveMockRating = (storage: MockStorage, movieId: number, score: number | null) => {
  const all = readRatings(storage);
  const username = getMockUsername(storage);
  const scores = { ...all[username] };

  if (score === null) delete scores[movieId];
  else scores[movieId] = { score, createdAt: scores[movieId]?.createdAt ?? Date.now() };

  storage.set(MOCK_STORAGE_KEYS.ratings, JSON.stringify({ ...all, [username]: scores }));
};

export const anonymizeMockRatings = (storage: MockStorage, username: string) => {
  const all = readRatings(storage);
  const ratings = all[username];

  if (!ratings) return;

  let index = 1;

  while (Object.hasOwn(all, `:deleted:${index}`)) index++;

  all[`:deleted:${index}`] = ratings;
  delete all[username];
  storage.set(MOCK_STORAGE_KEYS.ratings, JSON.stringify(all));
};

export const movieRatingSummary = (storage: MockStorage, movieId: number) => {
  const scores = Object.values(readRatings(storage)).flatMap((ratings) => {
    const score = ratings[movieId]?.score;
    return score === undefined ? [] : [score];
  });
  const demo = storage.get(MOCK_STORAGE_KEYS.listScenario) === "demo" && movieId !== 1000001;
  const baselineCount = demo ? 10 : 0;
  const baselineSum = demo ? 60 + (movieId % 40) : 0;
  const count = baselineCount + scores.length;
  const sum = scores.reduce((total, score) => total + score, baselineSum);

  return { ratings_count: count, average_rating: count === 0 ? null : Math.round((sum / count) * 10) / 10 };
};
