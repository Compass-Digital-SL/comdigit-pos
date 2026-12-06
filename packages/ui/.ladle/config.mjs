import { fileURLToPath } from "node:url";

/** @type {import("@ladle/react").UserConfig} */
export default {
  stories: "src/**/*.stories.{ts,tsx}",
  viteConfig: fileURLToPath(new URL("./vite.config.mjs", import.meta.url)),
};
