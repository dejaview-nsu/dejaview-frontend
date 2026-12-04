import { defineConfig } from "@hey-api/openapi-ts";

const route = "/users/me/username";

export default defineConfig({
  input: process.env.OPENAPI_SPEC ?? "../dejaview-docs/api/openapi.yaml",
  output: { path: "src/shared/api/generated/username" },
  parser: {
    filters: { operations: { include: [`PUT ${route}`] } },
    patch: {
      input: (spec) => {
        const paths = Object.entries(spec.paths ?? {}).filter(([path]) => path === route);
        if (paths.length === 0) throw new Error(`OpenAPI: отсутствует ${route}`);

        spec.paths = Object.fromEntries(paths);
      },
    },
  },
  plugins: ["@hey-api/typescript", "zod"],
});
