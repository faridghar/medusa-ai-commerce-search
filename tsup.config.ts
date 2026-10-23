import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/api/**/*.ts", "src/subscribers/**/*.ts", "src/workflows/**/*.ts", "src/services/**/*.ts", "src/scripts/**/*.ts", "!src/**/*.test.ts", "!src/**/*.spec.ts"],
  format: ["cjs", "esm"],
  dts: false,
  clean: true,
  external: [/^@medusajs\/.*/, "awilix"],
});
