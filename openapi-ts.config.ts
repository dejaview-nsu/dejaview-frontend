import { defineConfig } from "@hey-api/openapi-ts";

const normalizeSchema = (node: unknown): void => {
  if (Array.isArray(node)) {
    node.forEach(normalizeSchema);
    return;
  }

  if (node === null || typeof node !== "object") {
    return;
  }

  const record = node as Record<string, unknown>;

  if (record.type === "integer" && record.format === "int64") {
    delete record.format;
  }

  // Keep the NUL exclusion readable in generated regex literals.
  if (typeof record.pattern === "string") {
    record.pattern = record.pattern.replaceAll("\\u0000", "\\x00");
  }

  Object.values(record).forEach(normalizeSchema);
};

export default defineConfig({
  input: process.env.OPENAPI_SPEC ?? "../dejaview-docs/api/openapi.yaml",
  output: { path: "src/shared/api/generated" },
  parser: { patch: { input: normalizeSchema } },
  plugins: ["@hey-api/typescript", "zod"],
});
