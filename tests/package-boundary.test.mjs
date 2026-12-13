// texture-atlas-core のパッケージ境界ガード。
// - 公開面は pure-JS コアの 4 つだけ
// - src/ は相対 import と `@tir.jp/is-dev`(dev専用検証)だけで完結する(engine・ホスト・他の外部を import しない)
// - package.json の exports / files / scripts が単体パッケージの契約を守る
// - パッケージ名での自己参照と、公開面からのパッカー呼び出しが動く
// NB: 各 API の挙動はパッカー / 配置台帳 / レジストリ / 縮小寸法の unit が固定する。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import * as AtlasCore from "../src/index.mjs";

const CORE_EXPORTS = Object.freeze([
  "createAtlasPacker",
  "createAtlasPlacements",
  "createTextureRegistry",
  "getScaledDims",
  "DEFAULT_MAX_SCALE",
  "DEFAULT_PADDING",
]);

const srcUrl = new URL("../src/", import.meta.url);
const packageUrl = new URL("../", import.meta.url);

// 実行時依存として許すのは `@tir.jp/is-dev`(dev専用の検証)だけ
const ALLOWED_EXTERNALS = new Set(["@tir.jp/is-dev"]);

const importPaths = (source) => [
  ...source.matchAll(/(?:from|import\s*\(\s*)\s*["']([^"']+)["']/g),
].map((match) => match[1]);

test("package-boundary: pure-JS コアだけを公開する", () => {
  assert.deepEqual(Object.keys(AtlasCore).sort(), [...CORE_EXPORTS].sort());
  for (const name of CORE_EXPORTS) { assert.ok(AtlasCore[name] !== undefined, name); }
});

test("package-boundary: README が全公開exportに言及する(ドキュメント漂流の軽量検出)", async () => {
  const readme = await readFile(new URL("README.md", packageUrl), "utf8");
  for (const name of CORE_EXPORTS) {
    assert.ok(readme.includes(name), `README に ${name} の記載がある`);
  }
});

test("package-boundary: src/ の import は相対 + @tir.jp/is-dev だけで完結する", async () => {
  const files = (await readdir(srcUrl)).filter((name) => name.endsWith(".mjs"));
  assert.ok(files.length >= 4, "src/ のソースが読めているか");
  const violations = [];
  for (const name of files) {
    const source = await readFile(new URL(name, srcUrl), "utf8");
    for (const spec of importPaths(source)) {
      if (ALLOWED_EXTERNALS.has(spec)) { continue }
      const resolved = new URL(spec, new URL(name, srcUrl));
      if (!spec.startsWith("./") || !fileURLToPath(resolved).startsWith(fileURLToPath(srcUrl))) {
        violations.push(`${name} -> ${spec}`);
      }
      if (/wgsl-mosaic|params-schema|wgsl-prelude|platform|validate|texture-atlas-core/.test(spec)) {
        violations.push(`${name} -> ${spec} (forbidden name)`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("package-boundary: package.json が単体パッケージの契約を守る", async () => {
  const pkg = JSON.parse(await readFile(new URL("package.json", packageUrl), "utf8"));
  assert.equal(pkg.name, "@tir.jp/texture-atlas-core");
  assert.equal(pkg.exports["."], "./src/index.mjs");
  assert.deepEqual(Object.keys(pkg.exports), ["."]);
  assert.equal(pkg.main, "./src/index.mjs");
  assert.equal(pkg.module, "./src/index.mjs");
  assert.equal(pkg.sideEffects, false, "sideEffects: false で tree-shaking を妨げない");
  assert.ok(pkg.engines?.node, "engines.node を宣言する");
  assert.ok(Array.isArray(pkg.keywords) && pkg.keywords.includes("texture-atlas"), "keywords を持つ");
  assert.ok(pkg.files.includes("src"), "src が tarball に含まれる");
  assert.ok(!pkg.files.includes("dist"), "dist を含めない");
  assert.ok(!pkg.scripts?.build, "build を持たない");
  assert.ok(pkg.dependencies["@tir.jp/is-dev"], "dev専用検証の依存を持つ");
  assert.ok(pkg.devDependencies.oxlint, "lint 用の devDependency を持つ");
  assert.ok(pkg.devDependencies.rolldown, "prod-mode テスト用の rolldown を devDependency に持つ");
  assert.match(pkg.engines?.node ?? "", /20\.19/, "engines.node は rolldown の要求レンジに合わせる");
  assert.match(pkg.scripts.lint, /^oxlint/, "lint は oxlint");
  assert.match(pkg.scripts.test, /&& npm run lint$/, "npm test の最後に lint を実行する");
  assert.equal(pkg.repository?.url, "git+https://github.com/ayamada/texture-atlas-core.git", "repository は公開 github を指す");
  assert.equal(pkg.repository?.type, "git");
  assert.equal(pkg.homepage, "https://github.com/ayamada/texture-atlas-core#readme");
  assert.equal(pkg.bugs?.url, "https://github.com/ayamada/texture-atlas-core/issues");
  assert.equal(pkg.publishConfig?.access, "public", "scoped パッケージを public で publish する");
});

test("package-boundary: パッケージ名で自己参照できる", async () => {
  const viaPackage = await import("@tir.jp/texture-atlas-core");
  assert.deepEqual(Object.keys(viaPackage).sort(), [...CORE_EXPORTS].sort());
});

test("package-boundary: パッカーは (0,0) を透明デッドゾーンとして予約する", () => {
  const packer = AtlasCore.createAtlasPacker({ pageSize: 64, padding: 1 });
  assert.deepEqual(packer.place(4, 4), { x: 1, y: 1, w: 4, h: 4 });
  assert.equal(packer.count, 1);
  assert.equal(packer.free(packer.place(2, 2)), true);
});

