import { afterEach, describe, expect, it, vi } from "vitest";

import { type HttpMethod, zMovieReviewsPage } from "@/shared/api";
import { createMockStorage, createMockTransport, MOCK_STORAGE_KEYS, NO_MOCK_DELAYS } from "@/shared/api/mocks";

const setup = () => {
  const storage = createMockStorage(() => null);
  const transport = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const request = async (method: HttpMethod, path: string, body?: unknown, signal?: AbortSignal) => {
    const response = await transport({ method, path, body, signal, timeouts: { response: 5000 } });

    return { status: response.status, body: response.bodyText ? JSON.parse(response.bodyText) : undefined };
  };
  const login = (username = "delete_profile_author") =>
    request("POST", "/auth/login", { login: username, password: "example" });

  return { storage, request, login };
};

afterEach(() => vi.useRealTimers());

describe("profile deletion mock", () => {
  it("requires a session and ends it only after successful deletion", async () => {
    const { request, login } = setup();

    expect(await request("DELETE", "/users/me")).toMatchObject({
      status: 401,
      body: { code: "SESSION_REQUIRED" },
    });

    await login();

    expect(await request("DELETE", "/users/me")).toEqual({ status: 204, body: undefined });
    expect(await request("GET", "/auth/session")).toMatchObject({ status: 401 });
    expect(await request("GET", "/users/me")).toMatchObject({ status: 401 });
    expect(await request("DELETE", "/users/me")).toMatchObject({ status: 401 });
    expect(await login()).toMatchObject({ status: 400, body: { code: "AUTH_INVALID_CREDENTIALS" } });
    expect(await login("another_user")).toMatchObject({ status: 200 });
  });

  it("removes private lists and avatar while preserving anonymous reviews and movie ratings", async () => {
    const { storage, request, login } = setup();
    await login();
    storage.set(MOCK_STORAGE_KEYS.sessionAvatar, "https://example.com/avatar.png");
    storage.set(MOCK_STORAGE_KEYS.sessionPasswordless, "true");
    await request("PUT", "/users/me/lists/watched/157336");
    await request("PUT", "/movies/157336/rating", { score: 9 });
    const created = await request("POST", "/movies/157336/reviews", {
      verdict: "positive",
      title: "Сохранённый отзыв",
      body: "Хороший фильм. ".repeat(30),
    });

    expect(created.status).toBe(201);

    await login("another_user");
    await request("PUT", "/users/me/lists/watched/603");
    await request("PUT", "/movies/157336/rating", { score: 7 });
    await login();

    expect((await request("GET", "/movies/157336")).body).toMatchObject({ ratings_count: 2, average_rating: 8 });
    expect((await request("DELETE", "/users/me")).status).toBe(204);

    const reviews = zMovieReviewsPage.parse((await request("GET", "/movies/157336/reviews?sort=newest")).body);

    expect(reviews.reviews.find(({ review_id }) => review_id === created.body.review_id)).toEqual({
      ...created.body,
      username: null,
    });
    expect(reviews).not.toHaveProperty("own_review");
    expect((await request("GET", "/movies/157336")).body).toMatchObject({ ratings_count: 2, average_rating: 8 });
    expect(storage.get(`${MOCK_STORAGE_KEYS.lists}:delete_profile_author`)).toBeNull();
    expect(storage.get(MOCK_STORAGE_KEYS.sessionAvatar)).toBeNull();
    expect(storage.get(MOCK_STORAGE_KEYS.sessionPasswordless)).toBeNull();

    await login("another_user");

    expect((await request("GET", "/users/me/lists/watched")).body).toMatchObject({
      total: 1,
      movies: [{ movie_id: 603 }],
    });
    expect((await request("GET", "/users/me/ratings")).body).toMatchObject({
      total: 1,
      movies: [{ movie_id: 157336, user_rating: 7 }],
    });
    expect(await request("DELETE", `/reviews/${created.body.review_id}`)).toMatchObject({ status: 403 });
  });

  it("deletes a renamed account by its stable identity and removes only its private data", async () => {
    const { storage, request, login } = setup();
    await login();
    storage.set(MOCK_STORAGE_KEYS.sessionAvatar, "https://example.com/avatar.png");
    storage.set(MOCK_STORAGE_KEYS.sessionPasswordless, "true");
    await request("PUT", "/users/me/lists/watched/157336");
    await request("PUT", "/movies/157336/rating", { score: 9 });
    await request("PUT", "/reviews/1/reaction", { reaction: "like" });
    const created = await request("POST", "/movies/157336/reviews", {
      verdict: "positive",
      title: "Сохранённый отзыв",
      body: "Хороший фильм. ".repeat(30),
    });

    expect((await request("PUT", "/users/me/username", { username: "RenamedAuthor" })).status).toBe(204);
    await login("another_user");
    await request("PUT", "/users/me/lists/watched/603");
    await request("PUT", "/movies/157336/rating", { score: 7 });
    await request("PUT", `/reviews/${created.body.review_id}/reaction`, { reaction: "like" });
    await request("PUT", "/users/me/username", { username: "OtherAuthor" });
    await login("renamedauthor");

    expect((await request("GET", "/users/me")).body.username).toBe("RenamedAuthor");
    expect((await request("GET", "/users/me/reviews")).body.items[0].review.username).toBe("RenamedAuthor");
    expect(
      (await request("GET", "/movies/157336/reviews")).body.reviews.find(
        ({ review_id }: { review_id: number }) => review_id === 1,
      ).likes,
    ).toBe(19);
    expect((await request("DELETE", "/users/me")).status).toBe(204);

    const reviews = zMovieReviewsPage.parse((await request("GET", "/movies/157336/reviews?sort=newest")).body);

    expect(reviews.reviews.find(({ review_id }) => review_id === created.body.review_id)).toMatchObject({
      username: null,
      title: created.body.title,
      body: created.body.body,
      likes: 1,
    });
    expect((await request("GET", "/movies/157336")).body).toMatchObject({ ratings_count: 2, average_rating: 8 });
    expect(
      (await request("GET", "/movies/157336/reviews")).body.reviews.find(
        ({ review_id }: { review_id: number }) => review_id === 1,
      ).likes,
    ).toBe(18);
    expect(storage.get(`${MOCK_STORAGE_KEYS.lists}:delete_profile_author`)).toBeNull();
    expect(storage.get(MOCK_STORAGE_KEYS.sessionAvatar)).toBeNull();
    expect(storage.get(MOCK_STORAGE_KEYS.sessionPasswordless)).toBeNull();
    expect(JSON.parse(storage.get(MOCK_STORAGE_KEYS.usernames) ?? "[]")).toEqual([["another_user", "OtherAuthor"]]);
    expect(JSON.parse(storage.get(MOCK_STORAGE_KEYS.reviewReactions) ?? "[]")).toEqual([
      { reviewId: created.body.review_id, username: "another_user", reaction: "like" },
    ]);
    expect(JSON.parse(storage.get(MOCK_STORAGE_KEYS.ratings) ?? "{}")).not.toHaveProperty("delete_profile_author");

    for (const username of ["delete_profile_author", "DELETE_PROFILE_AUTHOR", "RenamedAuthor", "renamedauthor"]) {
      expect(await login(username)).toMatchObject({ status: 400, body: { code: "AUTH_INVALID_CREDENTIALS" } });
      expect((await request("GET", "/auth/session")).status).toBe(401);
    }

    expect((await login("OtherAuthor")).status).toBe(200);
    expect((await request("GET", "/users/me/lists/watched")).body).toMatchObject({
      total: 1,
      movies: [{ movie_id: 603 }],
    });
    expect((await request("GET", "/users/me/ratings")).body).toMatchObject({
      total: 1,
      movies: [{ movie_id: 157336, user_rating: 7 }],
    });
  });

  it("keeps a delayed deletion bound to the same account when its username changes", async () => {
    const { storage, request, login } = setup();
    await login();
    storage.set(MOCK_STORAGE_KEYS.deleteProfileScenario, "slow");
    vi.useFakeTimers();
    const deletion = request("DELETE", "/users/me");
    const rename = request("PUT", "/users/me/username", { username: "RenamedAuthor" });

    await vi.advanceTimersByTimeAsync(0);
    expect((await rename).status).toBe(204);
    await vi.advanceTimersByTimeAsync(3000);

    expect((await deletion).status).toBe(204);
    vi.useRealTimers();

    expect((await login()).status).toBe(400);
    expect((await login("RenamedAuthor")).status).toBe(400);
  });

  it.each([
    ["error", 500, "INTERNAL_ERROR"],
    ["RATE_LIMITED", 429, "RATE_LIMITED"],
  ])("retains the profile after %s and allows retry", async (scenario, status, code) => {
    const { storage, request, login } = setup();
    await login();
    await request("PUT", "/users/me/lists/watched/157336");
    storage.set(MOCK_STORAGE_KEYS.deleteProfileScenario, scenario);

    expect(await request("DELETE", "/users/me")).toMatchObject({ status, body: { code } });
    expect((await request("GET", "/users/me")).body.stats.watched_count).toBe(1);

    storage.remove(MOCK_STORAGE_KEYS.deleteProfileScenario);

    expect((await request("DELETE", "/users/me")).status).toBe(204);
  });

  it.each([
    ["NETWORK_ERROR", "network"],
    ["TIMEOUT", "timeout"],
  ])("does not remove the profile after %s", async (scenario, kind) => {
    const { storage, request, login } = setup();
    await login();
    storage.set(MOCK_STORAGE_KEYS.deleteProfileScenario, scenario);

    await expect(request("DELETE", "/users/me")).rejects.toMatchObject({ kind });
    expect((await request("GET", "/auth/session")).status).toBe(200);
  });

  it("expires the session without deleting the profile", async () => {
    const { storage, request, login } = setup();
    await login();
    storage.set(MOCK_STORAGE_KEYS.deleteProfileScenario, "SESSION_EXPIRED");

    expect(await request("DELETE", "/users/me")).toMatchObject({
      status: 401,
      body: { code: "SESSION_EXPIRED" },
    });
    expect((await request("GET", "/auth/session")).status).toBe(401);
    expect((await login()).status).toBe(200);
  });

  it("cancels a delayed deletion without changing data and permits another attempt", async () => {
    const { storage, request, login } = setup();
    await login();
    await request("PUT", "/users/me/lists/watched/157336");
    storage.set(MOCK_STORAGE_KEYS.deleteProfileScenario, "slow");
    vi.useFakeTimers();
    const controller = new AbortController();
    const deletion = request("DELETE", "/users/me", undefined, controller.signal);
    const rejected = expect(deletion).rejects.toMatchObject({ name: "AbortError" });

    controller.abort();
    await rejected;
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();

    expect((await request("GET", "/users/me")).body.stats.watched_count).toBe(1);
    storage.remove(MOCK_STORAGE_KEYS.deleteProfileScenario);
    expect((await request("DELETE", "/users/me")).status).toBe(204);
  });

  it("does not delete a new user's profile after a delayed request", async () => {
    const { storage, request, login } = setup();
    await login();
    storage.set(MOCK_STORAGE_KEYS.deleteProfileScenario, "slow");
    vi.useFakeTimers();
    const deletion = request("DELETE", "/users/me");
    const nextLogin = login("another_user");

    await vi.advanceTimersByTimeAsync(0);
    await nextLogin;
    await vi.advanceTimersByTimeAsync(3000);

    expect(await deletion).toMatchObject({ status: 401, body: { code: "SESSION_REQUIRED" } });
    vi.useRealTimers();

    expect((await request("GET", "/users/me")).body.username).toBe("another_user");
    expect((await login()).status).toBe(200);
  });
});
