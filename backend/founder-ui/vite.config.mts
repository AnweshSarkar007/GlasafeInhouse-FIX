import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: directory,
  base: "/founder-ui/",
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: path.resolve(directory, "../dist/founder"),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(directory, "index.html")
    }
  }
});
