import { invoke } from "@withease/factories";
import { createEvent, createStore, merge, sample } from "effector";

import { createChangePasswordFactory } from "@/features/change-password";
import { $$changeUsername } from "@/features/change-username";
import { createDeleteProfileFactory } from "@/features/delete-profile";
import { $$listRemoval, type ListRemoval } from "@/features/movie-lists";
import { $$movieRating } from "@/features/movie-rating";
import { createReviewEditor } from "@/features/review-editor";

import { $$session, createAuthorizedRouteFactory } from "@/entities/session";

import { isSessionError, sessionRequired } from "@/shared/api";
import { $$notifications } from "@/shared/lib/notifications";
import { router, routes } from "@/shared/routes";

import { PROFILE_TEXTS } from "../config";
import { DEFAULT_PROFILE_TAB, isListTab, isProfileTab, LIST_TABS, parseProfileTab, type ProfileTab } from "../lib";
import { createProfileListFactory, createProfileReviewsFactory } from "./list";
import { createProfileFactory } from "./profile";
import { createSignOutDialogFactory } from "./sign-out";

export const $$profile = invoke(createAuthorizedRouteFactory, { route: routes.profile, session: $$session });
export const $$userProfile = invoke(createProfileFactory);
export const $$profileLists = {
  want_to_watch: invoke(createProfileListFactory),
  watched: invoke(createProfileListFactory),
  ratings: invoke(createProfileListFactory),
};
export const $$profileReviews = invoke(createProfileReviewsFactory);
export const $$profileReviewEditor = invoke(createReviewEditor);
export const $$changePassword = invoke(createChangePasswordFactory, {
  $hasPassword: $$session.outputs.$user.map((user) => user?.has_password ?? true),
});
export const $$signOutDialog = invoke(createSignOutDialogFactory, {
  signOut: $$session.inputs.signOutRequested,
  signOutFailed: $$session.outputs.signOutFailed,
  $pending: $$session.outputs.$isSigningOut,
});
export const $$deleteProfile = invoke(createDeleteProfileFactory, {
  $authenticated: $$session.outputs.$isAuthenticated,
  sessionChanged: merge([$$session.outputs.sessionChanged, $$session.outputs.sessionReplaced]).map(() => undefined),
});

const { readyRoute } = $$profile.outputs;

const $pendingOnEntry = createStore<ListRemoval[]>([]);

export const tabSelected = createEvent<ProfileTab>();
export const comingSoonPressed = createEvent();

const $rawTab = router.$query.map((query) => query.tab ?? null);

export const $tab = $rawTab.map(parseProfileTab);

sample({ clock: readyRoute.opened, target: $$userProfile.inputs.opened });

sample({ clock: readyRoute.opened, source: $$listRemoval.outputs.$pending, target: $pendingOnEntry });

sample({ clock: [readyRoute.closed, $$session.outputs.sessionChanged], fn: () => [], target: $pendingOnEntry });

const removalFinished = sample({
  clock: $$listRemoval.outputs.removed,
  source: $pendingOnEntry,
  fn: (pending, removal) => ({
    ...removal,
    reconcile: pending.some(({ list, movieId }) => list === removal.list && movieId === removal.movieId),
  }),
});

sample({
  clock: [removalFinished, $$listRemoval.outputs.failed],
  source: $pendingOnEntry,
  fn: (pending, removal) => pending.filter(({ list, movieId }) => list !== removal.list || movieId !== removal.movieId),
  target: $pendingOnEntry,
});

for (const list of LIST_TABS) {
  const $$list = $$profileLists[list];

  sample({
    clock: [readyRoute.opened, $tab],
    source: { tab: $tab, opened: readyRoute.$isOpened, query: $$list.outputs.$query },
    filter: ({ tab, opened, query }) => opened && isListTab(tab) && tab === list && query === null,
    fn: () => ({ list, sort: "newest" as const, q: "", page: 1 }),
    target: $$list.inputs.opened,
  });

  sample({ clock: readyRoute.closed, target: $$list.inputs.closed });

  sample({ clock: $$movieRating.outputs.saved, target: $$list.inputs.ratingChanged });

  sample({
    clock: removalFinished,
    filter: (removal) => removal.list === list,
    target: $$list.inputs.movieRemoved,
  });
}

const reviewsEntered = sample({
  clock: [readyRoute.opened, $tab],
  source: { tab: $tab, opened: readyRoute.$isOpened, query: $$profileReviews.outputs.$query },
  filter: ({ tab, opened }) => opened && tab === "reviews",
  fn: ({ query }) => query,
});

sample({
  clock: reviewsEntered,
  filter: (query) => query === null,
  fn: () => ({ list: "reviews" as const, sort: "newest" as const, q: "", page: 1 }),
  target: $$profileReviews.inputs.opened,
});

sample({
  clock: reviewsEntered,
  filter: (query) => query !== null,
  target: [$$profileReviews.inputs.refreshed, $$userProfile.inputs.refreshed],
});

sample({ clock: $tab, filter: (tab) => tab !== "reviews", target: $$profileReviewEditor.inputs.deactivated });

sample({
  clock: [$$profileReviewEditor.outputs.saved, $$profileReviewEditor.outputs.invalidated],
  target: $$profileReviews.inputs.refreshed,
});

sample({
  clock: $$profileReviewEditor.outputs.deleted,
  fn: ({ movieId }) => ({ list: "reviews" as const, movieId }),
  target: $$profileReviews.inputs.movieRemoved,
});

sample({
  clock: [$$profileReviewEditor.outputs.deleted, $$profileReviewEditor.outputs.invalidated],
  target: $$userProfile.inputs.refreshed,
});

sample({ clock: $tab, filter: (tab) => tab !== "security", target: $$changePassword.inputs.reset });

sample({ clock: [$tab.updates, readyRoute.closed], target: $$movieRating.inputs.closed });

sample({ clock: $tab.updates, target: $$deleteProfile.inputs.closed });

sample({ clock: $$movieRating.outputs.saved, target: $$userProfile.inputs.refreshed });

sample({
  clock: [readyRoute.opened, $rawTab],
  source: { tab: $rawTab, query: router.$query, opened: readyRoute.$isOpened },
  filter: ({ tab, opened }) => opened && tab !== null && !isProfileTab(tab),
  fn: ({ query }) => ({
    query: Object.fromEntries(Object.entries(query).filter(([key]) => key !== "tab")),
    replace: true,
  }),
  target: routes.profile.open,
});

sample({
  clock: tabSelected,
  source: $tab,
  filter: (current, tab) => current !== tab,
  fn: (_, tab) => ({ query: tab === DEFAULT_PROFILE_TAB ? {} : { tab } }),
  target: routes.profile.open,
});

sample({
  clock: readyRoute.closed,
  target: [
    $$userProfile.inputs.closed,
    $$profileReviews.inputs.closed,
    $$profileReviewEditor.inputs.deactivated,
    $$changePassword.inputs.reset,
    $$changeUsername.inputs.closed,
    $$signOutDialog.inputs.closed,
    $$deleteProfile.inputs.closed,
  ],
});

sample({
  clock: $$listRemoval.outputs.removed,
  filter: ({ list }) => list === "watched",
  target: $$userProfile.inputs.refreshed,
});

sample({
  clock: $$listRemoval.outputs.failed,
  filter: ({ error }) => !isSessionError(error),
  fn: () => ({ text: PROFILE_TEXTS.removeFailed, tone: "error" as const }),
  target: $$notifications.inputs.shown,
});

sample({ clock: $$changePassword.outputs.succeeded, target: $$session.inputs.passwordSet });

sample({ clock: $$deleteProfile.outputs.deleted, target: $$session.inputs.profileDeleted });

sample({ clock: $$deleteProfile.outputs.unauthorized, target: sessionRequired });

sample({
  clock: $$session.outputs.usernameUpdated,
  target: [$$userProfile.inputs.refreshed, $$profileReviews.inputs.refreshed],
});

sample({
  clock: comingSoonPressed,
  fn: () => ({ text: PROFILE_TEXTS.comingSoon, tone: "info" as const }),
  target: $$notifications.inputs.shown,
});
