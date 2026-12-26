import { defineConfig } from "vite";
import { pagesPreviewPlugin } from "./scripts/pages-preview.mjs";
import { pwaBuildPlugin } from "./scripts/pwa-build.mjs";

export default defineConfig({
	appType: "mpa",
	plugins: [pwaBuildPlugin(), pagesPreviewPlugin()],
});
