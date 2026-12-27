import { defineConfig } from "vite";
import { pwaBuildPlugin } from "./scripts/pwa-build.mjs";
import { staticPreviewPlugin } from "./scripts/static-preview.mjs";

export default defineConfig({
	appType: "mpa",
	plugins: [pwaBuildPlugin(), staticPreviewPlugin()],
});
