import path from "node:path"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

// Built into the site as /app/viewer/ (see src/file.html). `npm run build` in this folder.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  base: "/app/viewer/",
  build: {
    outDir: "../src/app/viewer",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: path.resolve(__dirname, "src/main.tsx"),
      output: { entryFileNames: "viewer.js", chunkFileNames: "[name]-[hash].js", assetFileNames: (asset) => (asset.names?.[0]?.endsWith(".css") ? "viewer.css" : "[name]-[hash][extname]") },
    },
  },
  worker: { format: "es" },
})
