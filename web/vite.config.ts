import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const backend = "http://localhost:3000";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
  server: {
    port: 5173,
    // Em desenvolvimento, a API continua no servidor do bot (npm run dev).
    proxy: {
      "/api": backend,
      "/media": backend,
      "/avatar": backend,
      "/auth": backend,
    },
    // Permite abrir o Vite por um túnel (cloudflared) para testar a Activity.
    allowedHosts: true,
  },
});
