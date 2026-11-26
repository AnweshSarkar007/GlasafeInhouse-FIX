import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: directory,
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: [path.resolve(directory, "test/setup.ts")],
    include: ["test/**/*.test.{ts,tsx}"],
    globals: true
  }
});
