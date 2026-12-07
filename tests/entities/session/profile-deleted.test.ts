import { historyAdapter } from "@effector/router";
import { allSettled, fork, scopeBind } from "effector";
import { createMemoryHistory } from "history";
import { describe, expect, it } from "vitest";

import { $$session } from "@/entities/session";

import { transportFx } from "@/shared/api";
import { router } from "@/shared/routes";

import { createControlledTransport, jsonResponse } from "../../controlled-transport";
import { sessionInfo } from "../../session-scope";

describe("session after profile deletion", () => {
  it.each(["session", "login", "logout"] as const)(
    "aborts pending %s and ignores its late success after deletion",
    async (operation) => {
      const transport = createControlledTransport({ ignoreAbort: true });
      const scope = fork({ handlers: [[transportFx, transport.transport]] });

      await allSettled($$session.inputs.sessionCreated, { scope, params: sessionInfo });
      await allSettled(router.setHistory, {
        scope,
        params: historyAdapter(createMemoryHistory({ initialEntries: ["/about?from=profile"] })),
      });

      if (operation === "session") scopeBind($$session.inputs.sessionCheckRequested, { scope })();
      else if (operation === "logout") scopeBind($$session.inputs.signedOut, { scope })();
      else scopeBind($$session.inputs.signedIn, { scope })({ login: "movie_fan_42", password: "Kino#2026" });

      await transport.waitForCalls(1);
      const stale = transport.current();
      scopeBind($$session.inputs.profileDeleted, { scope })();

      expect(stale.request.signal?.aborted).toBe(true);
      expect(scope.getState($$session.outputs.$user)).toBeNull();
      expect(scope.getState($$session.outputs.$status)).toBe("guest");

      stale.resolve(jsonResponse(operation === "logout" ? 204 : 200, operation === "logout" ? "" : sessionInfo));
      await allSettled(scope);

      expect(scope.getState($$session.outputs.$status)).toBe("guest");
      expect(scope.getState($$session.outputs.$user)).toBeNull();
      expect(scope.getState(router.$path)).toBe("/");
      expect(scope.getState(router.$query)).toEqual({});
      expect(transport.calls).toHaveLength(1);

      const nextSession = { ...sessionInfo, user: { ...sessionInfo.user, username: "another_user" } };
      await allSettled($$session.inputs.sessionCreated, { scope, params: nextSession });
      expect(scope.getState($$session.outputs.$user)).toEqual(nextSession.user);

      scopeBind($$session.inputs.signedOut, { scope })();
      await transport.waitForCalls(2);
      transport.current().resolve(jsonResponse(204, ""));
      await allSettled(scope);
      expect(scope.getState($$session.outputs.$status)).toBe("guest");
    },
  );
});
