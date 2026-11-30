import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["**/*.test.{ts,tsx}"], exclude: ["node_modules", ".next"] },
  resolve: {
    alias: {
      "@": import.meta.dirname,
      // Next.js resolves "server-only" itself (it is not installed); in tests it is the
      // empty module Next.js uses on the server.
      "server-only": `${import.meta.dirname}/node_modules/next/dist/compiled/server-only/empty.js`,
    },
  },
});
