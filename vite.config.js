import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// Source lives in src/, static files (CNAME) in public/, and `npm run build`
// writes the site to dist/, which the GitHub Pages workflow publishes.
export default defineConfig({
  root: "src",
  publicDir: "../public",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
  plugins: [tailwindcss()],
});
