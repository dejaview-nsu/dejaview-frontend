import { type UserProfile } from "@/shared/api";
import { formatRating } from "@/shared/lib/format";

import { PROFILE_TEXTS } from "../config";

export const ProfileStats = ({ stats }: { stats: UserProfile["stats"] }) => {
  const hasRatings = stats.ratings_count > 0;
  const items = [
    { label: PROFILE_TEXTS.stats.watched, value: String(stats.watched_count) },
    { label: PROFILE_TEXTS.stats.ratings, value: String(stats.ratings_count) },
    { label: PROFILE_TEXTS.stats.averageRating, value: hasRatings ? formatRating(stats.average_rating) : null },
    { label: PROFILE_TEXTS.stats.reviews, value: String(stats.reviews_count) },
  ];

  return (
    <dl
      aria-label={PROFILE_TEXTS.statsLabel}
      className="grid w-full grid-cols-4 divide-x divide-dashed divide-divider md:w-auto"
    >
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="grid min-w-0 grid-rows-[auto_1fr] justify-items-center gap-1 px-1.5 py-1 text-center md:px-3 md:py-2 lg:min-w-[148px] lg:px-6"
        >
          <dt className="row-start-2 font-label text-xs leading-[1.2] font-semibold tracking-wider text-muted uppercase md:text-sm md:tracking-widest">
            {label}
          </dt>
          <dd className="row-start-1 font-heading text-xl leading-none font-bold text-ink md:text-[28px]">
            {value ?? (
              <span role="img" aria-label={PROFILE_TEXTS.noRatings}>
                —
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
};
