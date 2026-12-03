import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: process.env.OPENAPI_SPEC ?? "../dejaview-docs/api/openapi.yaml",
  output: { path: "src/shared/api/generated/avatar" },
  parser: {
    filters: { operations: { include: ["PUT /users/me/avatar", "DELETE /users/me/avatar"] } },
    patch: {
      input: (spec) => {
        const path = "/users/me/avatar";
        const avatarPaths = Object.entries(spec.paths ?? {}).filter(([key]) => key === path);
        if (avatarPaths.length === 0) throw new Error(`OpenAPI: отсутствует ${path}`);

        spec.paths = Object.fromEntries(avatarPaths);
      },
    },
  },
  plugins: ["@hey-api/typescript", "zod"],
});
