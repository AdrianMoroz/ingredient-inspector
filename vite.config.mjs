import { defineConfig } from "vite";
import { pwaBuildPlugin } from "./scripts/pwa-build.mjs";

export default defineConfig({ plugins: [pwaBuildPlugin()] });
