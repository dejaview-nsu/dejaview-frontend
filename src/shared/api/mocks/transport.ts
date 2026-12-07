import type { Transport } from "../transport/types";
import { AUTH_ROUTES } from "./auth";
import { userAvatar } from "./avatar";
import { deleteProfile } from "./delete-profile";
import { userMovieLists } from "./lists";
import { movieCard, movieRating } from "./movies";
import { userProfile } from "./profile";
import { movieReviews, myReviews, writeReview, writeReviewReaction } from "./reviews";
import { createSearchHandler } from "./search";
import type { MockStorage } from "./storage";
import { textSearch } from "./text-search";
import { updateMockUsername } from "./username";
import { type MockDelays, type MockHandler, mockNotFound } from "./utils";

const ROUTES: Record<string, MockHandler> = {
  ...AUTH_ROUTES,
  "POST /search/audio": createSearchHandler("audio"),
  "POST /search/image": createSearchHandler("image"),
  "POST /search/video": createSearchHandler("video"),
  "POST /search/text": textSearch,
  "GET /users/me": userProfile,
  "PUT /users/me/avatar": userAvatar,
  "DELETE /users/me/avatar": userAvatar,
  "DELETE /users/me": deleteProfile,
  "PUT /users/me/username": updateMockUsername,
};

export const createMockTransport =
  ({ storage, delays }: { storage: MockStorage; delays: MockDelays }): Transport =>
  async (request) => {
    const route = `${request.method} ${request.path}`;
    let handler = ROUTES[route];

    if (request.method === "GET" && /^\/movies\/[^/?]+$/.test(request.path)) handler = movieCard;
    if (request.method === "GET" && /^\/movies\/[^/?]+\/reviews(?:\?|$)/.test(request.path)) handler = movieReviews;
    if ((request.method === "PUT" || request.method === "DELETE") && /^\/movies\/[^/?]+\/rating$/.test(request.path))
      handler = movieRating;
    if (
      (request.method === "GET" && /^\/users\/me\/(?:movies|lists)\/[^/?]+(?:\?|$)/.test(request.path)) ||
      (request.method === "GET" && /^\/users\/me\/ratings(?:\?|$)/.test(request.path)) ||
      ((request.method === "PUT" || request.method === "DELETE") &&
        /^\/users\/me\/lists\/[^/?]+\/[^/?]+$/.test(request.path))
    )
      handler = userMovieLists;

    if (request.method === "GET" && /^\/users\/me\/reviews(?:\?|$)/.test(request.path)) handler = myReviews;
    if (
      (request.method === "POST" && /^\/movies\/[^/?]+\/reviews$/.test(request.path)) ||
      ((request.method === "PATCH" || request.method === "DELETE") && /^\/reviews\/[^/?]+$/.test(request.path))
    )
      handler = writeReview;

    if ((request.method === "PUT" || request.method === "DELETE") && /^\/reviews\/[^/?]+\/reaction$/.test(request.path))
      handler = writeReviewReaction;

    if (!handler) {
      console.warn(`Заглушки: нет заглушки для ${route}`);

      return mockNotFound(route);
    }

    return handler({ request, storage, delays });
  };
