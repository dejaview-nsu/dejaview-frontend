import { type Query } from "@effector/router";

import { parseReturnPath } from "@/shared/routes";

export type StoredMovieIntent<Intent> = {
  intent: Intent;
  returnPath: string;
  expiresAt: number;
};

const INTENT_LIFETIME = 24 * 60 * 60 * 1000;

const createStoredIntent = <Intent extends { movieId: string }>(
  intent: Intent,
  query: Query,
): StoredMovieIntent<Intent> => {
  const search = new URLSearchParams(
    Object.entries(query).flatMap(([key, value]) =>
      (Array.isArray(value) ? value : [value]).filter((item) => item !== null).map((item) => [key, String(item)]),
    ),
  ).toString();
  const path = `/movies/${intent.movieId}`;

  return { intent, returnPath: search ? `${path}?${search}` : path, expiresAt: Date.now() + INTENT_LIFETIME };
};

export const isIntentLocation = (
  record: StoredMovieIntent<{ movieId: string }>,
  { path, query }: { path: string | null; query: Query },
) => {
  if (path === null) return true;

  const moviePath = `/movies/${record.intent.movieId}`;

  if (path === moviePath) return true;

  if (path === "/login" || path === "/register") return parseReturnPath(query.redirect).path === moviePath;

  // These callbacks have no redirect parameter: the browser retained the intent before leaving for authentication.
  return path === "/auth/oidc" || path === "/confirm-email";
};

export const createMovieIntentStorage = <Intent extends { movieId: string }>(
  key: string,
  isIntent: (value: unknown) => value is Intent,
) => {
  const saveRecord = (record: StoredMovieIntent<Intent> | null) => {
    try {
      if (record) sessionStorage.setItem(key, JSON.stringify(record));
      else sessionStorage.removeItem(key);
    } catch {
      return;
    }
  };

  const readRecord = (): StoredMovieIntent<Intent> | null => {
    try {
      const value = JSON.parse(sessionStorage.getItem(key) ?? "null") as unknown;

      if (typeof value === "object" && value !== null) {
        const record = value as Partial<StoredMovieIntent<Intent>>;

        if (
          isIntent(record.intent) &&
          typeof record.returnPath === "string" &&
          parseReturnPath(record.returnPath).path === `/movies/${record.intent.movieId}` &&
          typeof record.expiresAt === "number" &&
          record.expiresAt > Date.now() &&
          record.expiresAt <= Date.now() + INTENT_LIFETIME
        ) {
          return record as StoredMovieIntent<Intent>;
        }
      }
    } catch {
      // Storage may be disabled or contain an incomplete value from an older application version.
    }

    saveRecord(null);

    return null;
  };

  return {
    createRecord: (intent: Intent, query: Query) => createStoredIntent(intent, query),
    readRecord,
    saveRecord,
  };
};
