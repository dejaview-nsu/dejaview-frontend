import { type MovieReview } from "@/shared/api";

export const TITLE_LIMIT = 150;
export const BODY_MIN = 300;
export const BODY_LIMIT = 10000;

export type Verdict = MovieReview["verdict"];
export type ReviewDraft = { verdict: Verdict | ""; title: string; body: string };
export type DraftField = keyof ReviewDraft;

export const VERDICTS: ReadonlyArray<{ value: Verdict; label: string }> = [
  { value: "positive", label: "Положительно" },
  { value: "neutral", label: "Нейтрально" },
  { value: "negative", label: "Негативно" },
];

export const emptyDraft: ReviewDraft = { verdict: "", title: "", body: "" };

export const limitInput = (value: string, limit: number, caret = value.length) => {
  const next = Array.from(value);
  if (next.length <= limit) return value;

  // Native selection offsets are UTF-16 indices, while the API limits count code points.
  const suffix = value.slice(caret);
  const available = limit - Array.from(suffix).length;
  if (available < 0) return next.slice(0, limit).join("");

  return next.slice(0, available).join("") + suffix;
};

export const changedFields = (review: MovieReview, draft: Omit<ReviewDraft, "title"> & { title?: string | null }) => ({
  ...(draft.verdict && draft.verdict !== review.verdict ? { verdict: draft.verdict } : {}),
  ...((draft.title || null) !== review.title ? { title: draft.title || null } : {}),
  ...(draft.body !== review.body ? { body: draft.body } : {}),
});

export const validateDraft = (draft: ReviewDraft) => {
  const bodyLength = Array.from(draft.body).length;
  const unsupported = "Символ U+0000 не поддерживается";

  let body: string | null = null;
  if (bodyLength < BODY_MIN) body = "Текст отзыва должен содержать не менее 300 символов.";
  if (draft.body.includes("\u0000")) body = unsupported;

  return {
    verdict: draft.verdict ? null : "Выберите вердикт отзыва.",
    title: draft.title.includes("\u0000") ? unsupported : null,
    body,
  };
};
