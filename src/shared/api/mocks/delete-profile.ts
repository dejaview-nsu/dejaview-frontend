import { TransportError } from "../transport/errors";
import { COMMON_ERRORS } from "./fixtures";
import { clearMockLists } from "./lists";
import { anonymizeMockRatings } from "./ratings";
import { anonymizeMockReviews } from "./reviews";
import {
  avatarStorageKey,
  clearMockSession,
  getMockAccountId,
  hasMockSession,
  markMockProfileDeleted,
} from "./session";
import { MOCK_STORAGE_KEYS } from "./storage";
import { type MockHandler, mockResponse, wait } from "./utils";

export const DELETE_PROFILE_SCENARIOS = [
  "success",
  "slow",
  "error",
  "RATE_LIMITED",
  "NETWORK_ERROR",
  "TIMEOUT",
  "SESSION_EXPIRED",
] as const;

export const deleteProfile: MockHandler = async ({ request, storage, delays }) => {
  const accountId = getMockAccountId(storage);
  const authenticated = hasMockSession(storage);
  const scenario = storage.get(MOCK_STORAGE_KEYS.deleteProfileScenario);

  await wait(scenario === "slow" ? Math.max(delays.jsonMs, 3000) : delays.jsonMs, request.signal);

  if (!authenticated || !hasMockSession(storage) || getMockAccountId(storage) !== accountId)
    return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);

  if (scenario === "SESSION_EXPIRED") {
    clearMockSession(storage);

    return mockResponse(401, COMMON_ERRORS.SESSION_EXPIRED);
  }

  if (scenario === "error") return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);
  if (scenario === "RATE_LIMITED") return mockResponse(429, COMMON_ERRORS.RATE_LIMITED);
  if (scenario === "NETWORK_ERROR" || scenario === "TIMEOUT")
    throw new TransportError(scenario === "TIMEOUT" ? "timeout" : "network");

  anonymizeMockReviews(storage, accountId);
  anonymizeMockRatings(storage, accountId);
  clearMockLists(storage);
  markMockProfileDeleted(storage, accountId);
  storage.remove(avatarStorageKey(accountId));
  storage.remove(MOCK_STORAGE_KEYS.sessionAvatar);
  storage.remove(MOCK_STORAGE_KEYS.sessionPasswordless);
  clearMockSession(storage);

  return mockResponse(204);
};
