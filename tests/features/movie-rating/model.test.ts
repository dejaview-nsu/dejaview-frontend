import { invoke } from "@withease/factories";
import { allSettled, createEvent, createStore, fork, scopeBind } from "effector";
import { describe, expect, it } from "vitest";

import { createMovieRatingFactory } from "@/features/movie-rating";

import { transportFx } from "@/shared/api";
import { MOVIE_FIXTURE } from "@/shared/api/mocks/movies";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";

describe("movie rating writes", () => {
  it("blocks concurrent writes for the same movie through the post-save reads and drops reads from an old session", async () => {
    const sessionChanged = createEvent();
    const $$rating = invoke(createMovieRatingFactory, { $authenticated: createStore(true), sessionChanged });
    const transport = createControlledTransport({ ignoreAbort: true });
    const scope = fork({ handlers: [[transportFx, transport.transport]] });
    const submit = scopeBind($$rating.inputs.submitted, { scope });
    const movieId = "157336";

    const saving = allSettled($$rating.inputs.submitted, { scope, params: { movieId, score: 8 } });
    await transport.waitForCalls(1);
    submit({ movieId, score: 9 });
    expect(transport.calls).toHaveLength(1);

    transport.current().resolve(jsonResponse(204, ""));
    await transport.waitForCalls(3);
    submit({ movieId, score: 10 });
    expect(transport.calls).toHaveLength(3);
    expect(scope.getState($$rating.outputs.$pendingMovieIds)).toEqual([movieId]);

    scopeBind(sessionChanged, { scope })();
    expect(transport.calls.slice(1).every(({ request }) => request.signal?.aborted)).toBe(true);

    for (const call of transport.calls.slice(1)) {
      call.resolve(
        jsonResponse(
          200,
          call.request.path.startsWith("/users/")
            ? { want_to_watch: false, watched: false, user_rating: 8 }
            : { ...MOVIE_FIXTURE, average_rating: 8, ratings_count: 1 },
        ),
      );
    }
    await saving;

    expect(scope.getState($$rating.outputs.$pendingMovieIds)).toEqual([]);
    expect(scope.getState($$rating.outputs.$rating)).toBeNull();
  });
});
