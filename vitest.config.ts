import { configDefaults, defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "packages/contracts/lib/**"],
    fileParallelism: false,
  },
});
