import { zChangeUsernameBody } from "../generated/username/zod.gen";
import { TransportError } from "../transport/errors";
import { COMMON_ERRORS, SESSION_USER } from "./fixtures";
import { REVIEW_FIXTURES } from "./movies";
import { getMockAccountId, hasMockSession, readMockUsernames } from "./session";
import { MOCK_STORAGE_KEYS } from "./storage";
import { type MockHandler, mockResponse, wait } from "./utils";

const accounts = [
  SESSION_USER.username,
  "anna_k",
  ...REVIEW_FIXTURES.flatMap(({ username }) => (username ? [username] : [])),
];

export const updateMockUsername: MockHandler = async ({ request, storage, delays }) => {
  const account = getMockAccountId(storage);
  const authenticated = hasMockSession(storage);
  await wait(delays.jsonMs, request.signal);

  if (!authenticated || !hasMockSession(storage) || account !== getMockAccountId(storage)) {
    return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);
  }

  const scenario = storage.get(MOCK_STORAGE_KEYS.usernameScenario);
  if (scenario === "network") throw new TransportError("network");
  if (scenario === "error") return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);

  const result = zChangeUsernameBody.safeParse(request.body);
  if (!result.success) {
    return mockResponse(400, {
      code: "AUTH_VALIDATION_ERROR",
      field: "username",
      message: "Введите корректное имя пользователя",
    });
  }

  const { username } = result.data;
  const aliases = readMockUsernames(storage);
  const knownAccounts = new Set([...accounts, ...aliases.keys()]);
  const taken = [...knownAccounts].some(
    (id) => id !== account && (aliases.get(id) ?? id).toLowerCase() === username.toLowerCase(),
  );
  if (taken) {
    return mockResponse(409, {
      code: "AUTH_USERNAME_TAKEN",
      field: "username",
      message: "Это имя пользователя уже занято",
    });
  }

  aliases.set(account, username);
  storage.set(MOCK_STORAGE_KEYS.usernames, JSON.stringify([...aliases]));
  return mockResponse(204);
};
