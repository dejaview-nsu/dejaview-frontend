import { COMMON_ERRORS } from "./fixtures";
import { avatarStorageKey, getMockAccountId, hasMockSession } from "./session";
import { MOCK_STORAGE_KEYS } from "./storage";
import { type MockHandler, mockResponse, wait } from "./utils";

const readDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export const userAvatar: MockHandler = async ({ request, storage, delays }) => {
  const accountId = getMockAccountId(storage);
  const authenticated = hasMockSession(storage);
  await wait(delays.jsonMs, request.signal);

  const stillAuthenticated = () => authenticated && hasMockSession(storage) && accountId === getMockAccountId(storage);
  if (!stillAuthenticated()) return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);
  if (storage.get(MOCK_STORAGE_KEYS.avatarScenario) === "error") {
    return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);
  }

  const key = avatarStorageKey(accountId);
  if (request.method === "DELETE") {
    storage.set(key, "");
    return mockResponse(204);
  }

  const file = request.body instanceof FormData ? request.body.get("file") : null;
  if (!(file instanceof Blob) || file.size === 0) {
    return mockResponse(400, { code: "FILE_REQUIRED", message: "Загрузите файл", field: "file" });
  }

  const avatarUrl = await readDataUrl(file);
  request.signal?.throwIfAborted();
  if (!stillAuthenticated()) return mockResponse(401, COMMON_ERRORS.SESSION_REQUIRED);

  storage.set(key, avatarUrl);
  if (storage.get(key) !== avatarUrl) return mockResponse(500, COMMON_ERRORS.INTERNAL_ERROR);

  return mockResponse(200, { avatar_url: avatarUrl });
};
