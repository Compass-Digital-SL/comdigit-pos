import { defineConfig, mergeConfig } from "vitest/config";
import base from "../../packages/config/vitest.base.mjs";

export default mergeConfig(base, defineConfig({}));
