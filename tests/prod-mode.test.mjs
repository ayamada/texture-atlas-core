// prod モード(`IS_DEV=false`)の挙動を、rolldown で実際に bundling して固定する。
// グローバル変数の付け替えのような近道はせず、`define: { IS_DEV: "false" }` で
// 本物の prod ビルド(コンシューマの bundler が行う DCE 込みの生成物)を作って走らせる。
// これにより次を固定する:
// - dev 専用 assert は prod ビルドから消えている(文字列がバンドルに残らない)
// - 計算結果に依存する項目は prod でも壊れない(常時throw / sentinel)
// - 正常系は prod ビルドでも dev と同じく動作する
// NB: テスト本体の console.log は全て単一文字列の連結で書く。複数引数の console.log は
//     util.inspect で整形され、FORCE_COLOR 環境や TTY では数値・null にANSIカラーが混じる為、
//     正規表現マッチが端末環境でのみ壊れる(実測済み)。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { rolldown } from "rolldown";

const tmpRoot = fileURLToPath(new URL("../tmp/", import.meta.url));

const runProd = async (body) => {
  mkdirSync(tmpRoot, { recursive: true });
  const dir = mkdtempSync(`${tmpRoot}prod-mode-`);
  try {
    const entryPath = `${dir}/entry.mjs`;
    writeFileSync(entryPath, `
import { createAtlasPacker, createAtlasPlacements, getScaledDims } from "../../src/index.mjs";
${body}
`);
    const bundle = await rolldown({
      input: entryPath,
      transform: { define: { IS_DEV: "false" } },
    });
    const { output } = await bundle.generate({ format: "esm" });
    const code = output[0].code;
    const bundlePath = `${dir}/bundle.mjs`;
    writeFileSync(bundlePath, code);
    const stdout = execFileSync(process.execPath, [bundlePath], { encoding: "utf8", timeout: 10000 });
    return { stdout, code };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("prod-mode: 正常系はdevと同じく動作し、dev専用assertはバンドルから消える", async () => {
  const { stdout, code } = await runProd(`
const packer = createAtlasPacker({ pageSize: 16, padding: 1 });
const rect = packer.place(4, 4);
console.log("placed: " + JSON.stringify(rect));
const placements = createAtlasPlacements({ pageSize: 16, padding: 1 });
console.log("placed2: " + JSON.stringify(placements.place("t1", 4, 4)));
console.log("dims: " + JSON.stringify(getScaledDims({ width: 300, height: 10, pageSize: 256 })));
`);
  assert.match(stdout, /placed: \{"x":1,"y":1,"w":4,"h":4\}/);
  assert.match(stdout, /dims: \{"scale":2,"scaledW":150,"scaledH":5,"fits":true\}/);
  // dev専用assertのメッセージがprodバンドルに残っていない(DCEの証拠)
  assert.equal(code.includes("found invalid parameters"), false, "assertOnlyValidParams2 は消える");
  assert.equal(code.includes("width must be a positive integer"), false, "place() の dev assert は消える");
  assert.equal(code.includes("textureKey must be a string"), false, "textureKey の dev assert は消える");
  assert.equal(code.includes("listener must be a function"), false, "subscribe の dev assert は消える");
  // 一方、常時throwのメッセージは残る
  assert.equal(code.includes("scale must be a positive number"), true, "常時throwは残る");
});

test("prod-mode: getScaledDims の不正引数はthrowし、無限ループしない", async () => {
  const { stdout } = await runProd(`
for (const params of [
  { width: 10, height: 10, scale: 0, pageSize: 16 },
  { width: 10, height: 10, scale: Number.NaN, pageSize: 16 },
  { width: 0, height: 10, pageSize: 16 },
  { width: 10, height: 10, pageSize: 2, padding: 1 },
  { width: 10, height: 10, pageSize: 16, maxScale: Number.NaN },
]) {
  try { getScaledDims(params); console.log("no-throw"); }
  catch (error) { console.log("throws:", error.message); }
}
console.log("done");
`);
  assert.doesNotMatch(stdout, /no-throw/);
  assert.match(stdout, /done$/m);
});

test("prod-mode: adoptPacker の前提違反はthrowする", async () => {
  const { stdout } = await runProd(`
const placements = createAtlasPlacements({ pageSize: 16, padding: 1 });
try {
  placements.adoptPacker(createAtlasPacker({ pageSize: 64, padding: 1 }));
  console.log("no-throw mismatch");
} catch (error) { console.log("mismatch throws:", error.message); }
placements.place("t1", 4, 4);
try {
  placements.adoptPacker(createAtlasPacker({ pageSize: 16, padding: 1 }));
  console.log("no-throw nonempty");
} catch (error) { console.log("nonempty throws:", error.message); }
console.log("pageSize: " + placements.pageSize + " count: " + placements.count);
`);
  assert.match(stdout, /mismatch throws: atlas placements: packer pageSize must match/);
  assert.match(stdout, /nonempty throws: atlas placements: adoptPacker requires an empty/);
  assert.match(stdout, /pageSize: 16 count: 1/);
});

test("prod-mode: 生成時の不正設定はthrowし、place系の失敗はnullになる", async () => {
  const { stdout } = await runProd(`
try { createAtlasPacker({ pageSize: 2, padding: 1 }); console.log("no-throw config"); }
catch (error) { console.log("config throws:", error.message); }
const packer = createAtlasPacker({ pageSize: 8, padding: 1 });
console.log("invalid dims: " + packer.place(0, 4));
const placements = createAtlasPlacements({ pageSize: 16, padding: 1 });
placements.place("k", 4, 4);
console.log("duplicate place: " + placements.place("k", 4, 4));
console.log("missing rect: " + placements.rect("missing") + " missing uv: " + placements.uvRect("missing"));
`);
  assert.match(stdout, /config throws: atlas packer: pageSize must be greater/);
  assert.match(stdout, /invalid dims: null/);
  assert.match(stdout, /duplicate place: null/);
  assert.match(stdout, /missing rect: null missing uv: null/);
});
