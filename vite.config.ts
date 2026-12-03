import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), { name: "dev-no-csp", apply: "serve", transformIndexHtml: (h: string) => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "") }],
  base: "./",
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: { port: 5173, strictPort: true },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
