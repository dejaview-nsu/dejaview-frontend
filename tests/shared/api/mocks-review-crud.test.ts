import { describe, expect, it } from "vitest";

import { type HttpMethod, zMovieReview, zMovieReviewsPage } from "@/shared/api";
import { createMockStorage, createMockTransport, NO_MOCK_DELAYS } from "@/shared/api/mocks";

const setup = () => {
  const storage = createMockStorage(() => null);
  const transport = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const request = async (method: HttpMethod, path: string, body?: unknown) => {
    const response = await transport({ method, path, body, timeouts: { response: 1000 } });

    return { status: response.status, data: response.bodyText ? JSON.parse(response.bodyText) : undefined };
  };

  const login = (login: string) => request("POST", "/auth/login", { login, password: "example" });

  return { request, login };
};

describe("review API integration", () => {
  const path = "/movies/157336/reviews";
  const payload = { verdict: "neutral", title: "🎞".repeat(150), body: "🎬".repeat(10_000) };

  it("preserves lists, ratings, review ownership and reactions when the username changes", async () => {
    const { request, login } = setup();
    await login("review_author");
    const created = await request("POST", path, payload);
    const reviewId = created.data.review_id;
    const list = "/users/me/lists/want_to_watch";

    expect((await request("PUT", list + "/157336")).status).toBe(204);
    expect((await request("PUT", "/movies/157336/rating", { score: 9 })).status).toBe(204);
    expect((await request("PUT", "/reviews/1/reaction", { reaction: "like" })).status).toBe(204);
    expect((await request("PUT", "/users/me/username", { username: "renamed_author" })).status).toBe(204);

    expect((await request("GET", list)).data.movies[0]).toMatchObject({ movie_id: 157336, user_rating: 9 });
    expect((await request("GET", "/users/me")).data).toMatchObject({
      username: "renamed_author",
      stats: { ratings_count: 1, reviews_count: 1 },
    });
    expect((await request("GET", "/users/me/reviews")).data.items[0].review).toMatchObject({
      username: "renamed_author",
      review_id: reviewId,
    });
    const publicPage = zMovieReviewsPage.parse((await request("GET", path)).data);
    expect(publicPage.own_review?.username).toBe("renamed_author");
    expect(publicPage.reviews.find((review) => review.review_id === 1)?.my_reaction).toBe("like");

    await login("other_author");
    expect((await request("GET", path + "?sort=newest")).data.reviews[0]).toMatchObject({
      review_id: reviewId,
      username: "renamed_author",
    });
    expect((await request("PATCH", "/reviews/" + reviewId, { title: "Other" })).status).toBe(403);

    await login("renamed_author");
    const edited = await request("PATCH", "/reviews/" + reviewId, { title: "Edited" });
    expect(edited.data).toMatchObject({ username: "renamed_author", title: "Edited" });
    expect((await request("DELETE", "/reviews/1/reaction")).status).toBe(204);
  });

  it("keeps movie ratings and review statistics independent in profile responses", async () => {
    const { request, login } = setup();
    await login("review_and_rating_author");
    const created = await request("POST", path, payload);

    expect((await request("PUT", "/movies/157336/rating", { score: 9 })).status).toBe(204);
    expect((await request("GET", "/users/me")).data.stats).toMatchObject({
      reviews_count: 1,
      ratings_count: 1,
      average_rating: 9,
    });
    expect((await request("GET", "/users/me/reviews")).data.items[0].movie).toMatchObject({
      user_rating: 9,
      average_rating: 9,
    });
    expect((await request("GET", "/users/me/ratings")).data.movies[0].user_rating).toBe(9);

    expect((await request("DELETE", "/reviews/" + created.data.review_id)).status).toBe(204);
    expect((await request("GET", "/users/me")).data.stats).toMatchObject({
      reviews_count: 0,
      ratings_count: 1,
      average_rating: 9,
    });
  });

  it("uses code point lengths for published reviews, list responses and profile statistics", async () => {
    const { request, login } = setup();
    expect((await request("POST", path, payload)).status).toBe(401);
    await login("review_author");
    expect((await request("POST", path, { ...payload, body: "🎬".repeat(299) })).status).toBe(400);
    const created = await request("POST", path, payload);
    expect(created.status).toBe(201);
    const review = zMovieReview.parse(created.data);
    expect(review.is_edited).toBe(false);
    const id = review.review_id;

    expect((await request("POST", path, payload)).status).toBe(409);
    const first = zMovieReviewsPage.parse((await request("GET", path)).data);
    expect(first.own_review?.review_id).toBe(id);
    expect(first.reviews.map((item) => item.review_id)).not.toContain(id);
    expect((await request("GET", path + "?page=2")).data).not.toHaveProperty("own_review");
    expect((await request("GET", "/users/me")).data.stats.reviews_count).toBe(1);
    expect((await request("GET", "/users/me/reviews?q=СТЕЛ")).data.items[0].review.review_id).toBe(id);
    expect((await request("GET", "/users/me/reviews?q=другой")).data.total).toBe(0);

    const edited = await request("PATCH", "/reviews/" + id, { title: null });
    expect(edited.data).toMatchObject({ title: null, is_edited: true, created_at: review.created_at });
    await login("other_author");
    expect((await request("GET", "/users/me/reviews")).data.total).toBe(0);
    expect((await request("GET", path + "?sort=newest")).data.reviews[0].review_id).toBe(id);
    expect((await request("PATCH", "/reviews/" + id, { title: "X" })).status).toBe(403);
    expect((await request("DELETE", "/reviews/" + id)).status).toBe(403);

    await login("review_author");
    expect((await request("DELETE", "/reviews/" + id)).status).toBe(204);
    expect((await request("GET", "/users/me")).data.stats.reviews_count).toBe(0);
    expect((await request("GET", path)).data).not.toHaveProperty("own_review");
    expect((await request("POST", path, payload)).status).toBe(201);
  });
});
