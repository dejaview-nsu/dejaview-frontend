import { Film } from "lucide-react";
import { useState } from "react";

import { cn } from "@/shared/lib/cn";

export const MoviePoster = ({
  url,
  title,
  variant = "card",
}: {
  url: string | null;
  title: string;
  variant?: "card" | "detail" | "tile" | "thumbnail";
}) => {
  const [failed, setFailed] = useState(false);
  const className = cn(
    "mx-auto aspect-[2/3] w-full shrink-0 object-cover",
    variant === "card" && "max-w-[200px] rounded-sm",
    variant === "detail" && "border-2 border-border-strong shadow-hard-lg",
    variant === "thumbnail" && "border-2 border-border-strong bg-poster-placeholder",
  );

  if (!url || failed)
    return (
      <div
        role="img"
        aria-label={`Нет постера фильма «${title}»`}
        className={cn(
          className,
          "flex flex-col items-center justify-center gap-3 bg-poster-placeholder text-center text-sm text-on-dark",
          variant !== "thumbnail" && "p-6",
        )}
      >
        {variant !== "thumbnail" && (
          <>
            <Film size={40} aria-hidden="true" />
            <span>Нет постера</span>
          </>
        )}
      </div>
    );
  return <img className={className} src={url} alt={`Постер фильма «${title}»`} onError={() => setFailed(true)} />;
};
