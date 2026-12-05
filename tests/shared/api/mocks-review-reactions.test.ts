import { allSettled, createEffect, fork } from "effector";
import { describe, expect, it, vi } from "vitest";

import { deleteReviewReaction, type HttpMethod, setReviewReaction, transportFx, zMovieReviewsPage } from "@/shared/api";
import { createMockStorage, createMockTransport, NO_MOCK_DELAYS } from "@/shared/api/mocks";

const setReactionFx = createEffect(setReviewReaction);
const deleteReactionFx = createEffect(deleteReviewReaction);

const setup = () => {
  const storage = createMockStorage(() => null);
  const transport = createMockTransport({ storage, delays: NO_MOCK_DELAYS });
  const request = async (method: HttpMethod, path: string, body?: unknown) => {
    const response = await transport({ method, path, body, timeouts: { response: 1000 } });

    return { status: response.status, data: response.bodyText ? JSON.parse(response.bodyText) : undefined };
  };
  const login = (login: string) => request("POST", "/auth/login", { login, password: "example" });
  const reviews = async () => zMovieReviewsPage.parse((await request("GET", "/movies/157336/reviews")).data);

  return { request, login, reviews, storage };
};

describe("review reactions API", () => {
  it("sends PUT and DELETE with the caller's abort signal and accepts empty 204 responses", async () => {
    const transport = vi.fn(async () => ({ status: 204, bodyText: "", getHeader: () => null }));
    const scope = fork({ handlers: [[transportFx, transport]] });
    const signal = new AbortController().signal;

    expect(await allSettled(setReactionFx, { scope, params: { reviewId: 42, reaction: "like", signal } })).toEqual({
      status: "done",
      value: undefined,
    });
    expect(transport).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: "PUT", path: "/reviews/42/reaction", body: { reaction: "like" }, signal }),
    );

    expect(await allSettled(deleteReactionFx, { scope, params: { reviewId: 42, signal } })).toEqual({
      status: "done",
      value: undefined,
    });
    expect(transport).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: "DELETE", path: "/reviews/42/reaction", signal }),
    );
  });

  it("persists a selected reaction, switches it and removes it without double counting", async () => {
    const { request, login, reviews } = setup();
    const original = (await reviews()).reviews[0];
    const path = `/reviews/${original.review_id}/reaction`;
    const readReview = async () => (await reviews()).reviews.find((review) => review.review_id === original.review_id);

    expect(original).not.toHaveProperty("my_reaction");
    expect((await request("PUT", path, { reaction: "like" })).status).toBe(401);
    expect((await request("DELETE", path)).status).toBe(401);
    await login("review_reader");
    expect(await readReview()).toMatchObject({ my_reaction: null });

    expect((await request("PUT", path, { reaction: "like" })).status).toBe(204);
    expect((await request("PUT", path, { reaction: "like" })).status).toBe(204);
    expect(await readReview()).toMatchObject({
      likes: original.likes + 1,
      dislikes: original.dislikes,
      my_reaction: "like",
    });

    expect((await request("PUT", path, { reaction: "dislike" })).status).toBe(204);
    expect(await readReview()).toMatchObject({
      likes: original.likes,
      dislikes: original.dislikes + 1,
      my_reaction: "dislike",
    });
    expect((await request("PUT", path, { reaction: "other" })).status).toBe(400);
    expect(await readReview()).toMatchObject({ my_reaction: "dislike" });

    expect((await request("DELETE", path)).status).toBe(204);
    expect((await request("DELETE", path)).status).toBe(204);
    expect(await readReview()).toMatchObject({ likes: original.likes, dislikes: original.dislikes, my_reaction: null });
  });

  it("keeps reactions isolated per user and exposes updated counts in profile and sorted lists", async () => {
    const { request, login, reviews } = setup();
    await login("review_author");
    const created = await request("POST", "/movies/157336/reviews", {
      verdict: "neutral",
      title: null,
      body: "А".repeat(300),
    });
    const path = `/reviews/${created.data.review_id}/reaction`;
    expect((await request("PUT", path, { reaction: "like" })).status).toBe(403);
    expect((await request("DELETE", path)).status).toBe(403);

    await login("first_reader");
    await request("PUT", path, { reaction: "like" });
    await login("second_reader");
    const newest = (await request("GET", "/movies/157336/reviews?sort=newest")).data.reviews[0];
    expect(newest).toMatchObject({ likes: 1, dislikes: 0, my_reaction: null });
    await request("PUT", path, { reaction: "dislike" });

    await login("review_author");
    expect((await reviews()).own_review).toMatchObject({ likes: 1, dislikes: 1 });
    expect((await request("GET", "/users/me/reviews")).data.items[0].review).toMatchObject({ likes: 1, dislikes: 1 });
    await request("DELETE", `/reviews/${created.data.review_id}`);
    expect((await request("PUT", path, { reaction: "like" })).status).toBe(404);

    const original = (await reviews()).reviews;
    await request("PUT", `/reviews/${original[1].review_id}/reaction`, { reaction: "like" });
    expect((await reviews()).reviews[0].review_id).toBe(original[1].review_id);
  });

  it("does not save a cancelled request", async () => {
    const { login, reviews, storage } = setup();
    await login("review_reader");
    const review = (await reviews()).reviews[0];
    const transport = createMockTransport({ storage, delays: { ...NO_MOCK_DELAYS, jsonMs: 50 } });
    const controller = new AbortController();
    const pending = transport({
      method: "PUT",
      path: `/reviews/${review.review_id}/reaction`,
      body: { reaction: "like" },
      signal: controller.signal,
      timeouts: { response: 1000 },
    });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect((await reviews()).reviews[0]).toEqual(review);
  });
});
