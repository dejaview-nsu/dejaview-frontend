export type MockStorage = {
  get: (key: string) => string | null;
  set: (key: string, value: string) => void;
  remove: (key: string) => void;
};

export const MOCK_STORAGE_KEYS = {
  session: "dejaview:mocks:session",
  sessionUser: "dejaview:mocks:session-user",
  usernames: "dejaview:mocks:usernames",
  usernameScenario: "dejaview:mocks:username",
  sessionPasswordless: "dejaview:mocks:session-passwordless",
  sessionAvatar: "dejaview:mocks:session-avatar",
  avatarScenario: "dejaview:mocks:avatar",
  searchScenario: "dejaview:mocks:search",
  loginScenario: "dejaview:mocks:login",
  authScenario: "dejaview:mocks:auth",
  movieScenario: "dejaview:mocks:movie",
  reviewScenario: "dejaview:mocks:reviews",
  authoredReviews: "dejaview:mocks:authored-reviews",
  reviewReactions: "dejaview:mocks:review-reactions",
  ratings: "dejaview:mocks:ratings",
  ratingScenario: "dejaview:mocks:rating-scenario",
  lists: "dejaview:mocks:lists",
  listScenario: "dejaview:mocks:list-scenario",
  profileScenario: "dejaview:mocks:profile",
  deleteProfileScenario: "dejaview:mocks:delete-profile",
  deletedProfiles: "dejaview:mocks:deleted-profiles",
} as const;

export const withScenarioEnv = (
  storage: MockStorage,
  { search, auth }: { search?: string; auth?: string },
): MockStorage => ({
  ...storage,
  get: (key) => {
    if (key === MOCK_STORAGE_KEYS.searchScenario && search) return search;

    if (key === MOCK_STORAGE_KEYS.authScenario) return storage.get(key) ?? (auth || null);

    return storage.get(key);
  },
});

export const createMockStorage = (resolveStorage: () => Storage | null | undefined): MockStorage => {
  const memory = new Map<string, string>();

  const attempt = (action: (storage: Storage) => void): boolean => {
    try {
      const storage = resolveStorage();

      if (!storage) {
        return false;
      }

      action(storage);

      return true;
    } catch {
      return false;
    }
  };

  return {
    get: (key) => {
      let value: string | null = null;

      return attempt((storage) => (value = storage.getItem(key))) ? value : (memory.get(key) ?? null);
    },
    set: (key, value) => {
      if (!attempt((storage) => storage.setItem(key, value))) {
        memory.set(key, value);
      }
    },
    remove: (key) => {
      memory.delete(key);
      attempt((storage) => storage.removeItem(key));
    },
  };
};
