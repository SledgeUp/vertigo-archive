import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const readJson = (path) =>
  JSON.parse(readFileSync(new URL(path, root), "utf8"));
const packages = [
  "interfaces",
  "lopmm-core",
  "protocol-client",
  "api",
  "web",
  "admin",
  "ens",
  "cre",
  "bots",
  "design",
  "api-host",
  "consumer-contracts",
  "consumer-api",
  "consumer-web",
  "prediction-core",
];
const names = new Set(packages.map((name) => `@vertigo/${name}`));
for (const name of packages) {
  const manifest = readJson(`packages/${name}/package.json`);
  assert.equal(manifest.name, `@vertigo/${name}`);
  assert.equal(manifest.private, true);
  assert.ok(existsSync(new URL(`packages/${name}/src/index.ts`, root)));
  for (const [dependency, version] of Object.entries(
    manifest.dependencies ?? {},
  )) {
    if (dependency.startsWith("@vertigo/")) {
      assert.ok(
        names.has(dependency),
        `Unknown workspace dependency: ${dependency}`,
      );
      assert.equal(version, "workspace:*");
    } else {
      assert.match(
        version,
        /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/,
        `External dependency must be pinned: ${dependency}`,
      );
    }
  }
  const dependencies = Object.keys(manifest.dependencies ?? {});
  if (name === "web") assert.ok(!dependencies.includes("@vertigo/api"));
  if (name === "admin") assert.ok(!dependencies.some((d) => d === "@vertigo/api" || d === "@vertigo/web"));
  if (name === "design") assert.ok(!dependencies.some((d) => d.startsWith("@vertigo/")));
  if (name === "api") assert.ok(!dependencies.includes("@vertigo/web"));
  if (name === "api-host") assert.ok(!dependencies.some((d) => d === "@vertigo/web" || d === "@vertigo/admin"));
  if (name === "lopmm-core") assert.equal(dependencies.length, 0);
  if (name.startsWith("consumer-")) assert.ok(!dependencies.some((d) => d.startsWith("@vertigo/") && !d.startsWith("@vertigo/consumer-") && d !== "@vertigo/prediction-core"), "Consumer imports legacy workspace dependency");
  if (name === "prediction-core") assert.equal(dependencies.length, 0, "prediction-core must stay pure (no dependencies)");
}
for (const path of [
  "docs/VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md",
  "docs/consumer/TEAM_BUILD_PLAN.md",
  "docs/consumer/ENGINEER_A.md",
  "docs/consumer/ENGINEER_B.md",
  "docs/consumer/SHARED_CONTRACT.md",
  "docs/consumer/DECISION_LOG.md",
  "REPO_STRUCTURE.md",
  ".env.example",
  "packages/contracts/foundry.toml",
  "docs/DEPLOYMENT.md",
]) {
  assert.ok(existsSync(new URL(path, root)), `Missing ${path}`);
}
console.log(
  `Workspace structure checked: ${packages.length} TypeScript packages and separate Foundry project at ${fileURLToPath(new URL("packages/contracts", root))}`,
);
