import { describe, expect, it } from "vitest";

import { zMovieCard, zUserMovieState } from "@/shared/api";

const legacyMovie = {
  movie_id: 157336,
  title: "Интерстеллар",
  original_title: "Interstellar",
  year: 2014,
  age_rating: "12+",
  poster_url: null,
  runtime_min: 169,
  overview: null,
  genres: [],
  countries: [],
  crew: [],
  actors: [],
};

describe("movie API compatibility", () => {
  it("normalizes missing rating fields from older backends", () => {
    expect(zMovieCard.parse(legacyMovie)).toMatchObject({ average_rating: null, ratings_count: 0 });
    expect(zUserMovieState.parse({ want_to_watch: true, watched: false })).toEqual({
      want_to_watch: true,
      watched: false,
      user_rating: null,
    });
  });

  it("preserves valid rating values and explicit nulls", () => {
    expect(zMovieCard.parse({ ...legacyMovie, average_rating: 8.6, ratings_count: 20 })).toMatchObject({
      average_rating: 8.6,
      ratings_count: 20,
    });
    expect(zMovieCard.parse({ ...legacyMovie, average_rating: null, ratings_count: 0 })).toMatchObject({
      average_rating: null,
      ratings_count: 0,
    });

    for (const user_rating of [null, 1, 10]) {
      expect(zUserMovieState.parse({ want_to_watch: false, watched: true, user_rating }).user_rating).toBe(user_rating);
    }
  });

  it.each([
    { average_rating: "8.6" },
    { average_rating: -1 },
    { average_rating: 11 },
    { ratings_count: null },
    { ratings_count: -1 },
    { ratings_count: 1.5 },
  ])("rejects malformed rating fields instead of substituting defaults: %j", (ratings) => {
    expect(zMovieCard.safeParse({ ...legacyMovie, ...ratings }).success).toBe(false);
  });

  it.each(["9", 0, 11, 1.5])("rejects invalid personal rating %s", (user_rating) => {
    expect(zUserMovieState.safeParse({ want_to_watch: false, watched: true, user_rating }).success).toBe(false);
  });
});
