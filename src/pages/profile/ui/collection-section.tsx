import { useUnit } from "effector-react";
import { type ReactNode, useRef } from "react";

import type { createProfileListFactory, createProfileReviewsFactory } from "../model/list";
import { ListPagination } from "./list-pagination";
import { ListToolbar } from "./list-toolbar";

export const CollectionSection = ({
  model,
  children,
}: {
  model: ReturnType<typeof createProfileListFactory> | ReturnType<typeof createProfileReviewsFactory>;
  children: ReactNode;
}) => {
  const { query, pages, status, fullTotal, selectPage } = useUnit({
    query: model.outputs.$query,
    pages: model.outputs.$pageCount,
    status: model.outputs.$status,
    fullTotal: model.outputs.$fullTotal,
    selectPage: model.inputs.pageSelected,
  });
  const start = useRef<HTMLDivElement>(null);
  const isEmpty = status === "ready" && fullTotal === 0;

  return (
    <div ref={start} className="scroll-mt-4" aria-busy={status === "loading"}>
      {query && !isEmpty && (
        <ListToolbar model={model} sort={query.sort} hasAppliedSearch={query.list === "ratings" || Boolean(query.q)} />
      )}
      {children}

      {query && pages > 0 && (
        <ListPagination
          page={Math.min(query.page, pages)}
          total={pages}
          onSelect={(page) => {
            if (page === query.page || page < 1 || page > pages) return;

            selectPage(page);
            start.current?.scrollIntoView?.({ block: "start" });
          }}
        />
      )}
    </div>
  );
};
