// テクスチャレジストリ(createTextureRegistry)の unit。
// 購読の通知回数・clear の通知・textureKey の非再利用(ABA 防止)・
// listener の例外隔離を固定する。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import { createTextureRegistry } from "../src/texture-registry.mjs";

test("texture-registry: textureKey と不透明な entry を Map 互換で保持する", () => {
  const registry = createTextureRegistry();
  // entry の中身は core では解釈しない(engine が backend 固有の契約として読む)
  const entry = { anything: "opaque" };
  assert.equal(registry.register(entry), "t1");
  assert.equal(registry.get("t1"), entry);
  assert.equal(registry.get("missing"), undefined, "Map.get に準拠して未登録はundefined");
  assert.equal(registry.has("t1"), true);
  assert.equal(registry.size, 1);
  // 反復は [textureKey, entry] の Map 互換
  assert.deepEqual([...registry], [["t1", entry]]);
  assert.deepEqual([...registry.keys()], ["t1"]);
  assert.deepEqual([...registry.values()], [entry]);
  assert.deepEqual([...registry.entries()], [["t1", entry]]);
  assert.equal(registry.unregister("t1"), true);
  assert.equal(registry.unregister("t1"), false);
  assert.equal(registry.size, 0);
});

test("texture-registry: register / unregister は購読者へ 1 回ずつ通知し、キーを渡す", () => {
  const registry = createTextureRegistry();
  const seen = [];
  registry.subscribe((key) => { seen.push(key) });
  const key = registry.register({});
  assert.deepEqual(seen, [key]);
  assert.equal(registry.unregister(key), true);
  assert.deepEqual(seen, [key, key]);
  assert.equal(registry.unregister(key), false, "未登録の unregister は通知しない");
  assert.deepEqual(seen, [key, key]);
});

test("texture-registry: clear は購読者へ 1 回だけ通知し、キーはnullを渡す", () => {
  const registry = createTextureRegistry();
  registry.register({});
  registry.register({});
  const seen = [];
  registry.subscribe((key) => { seen.push(key) });
  registry.clear();
  assert.deepEqual(seen, [null]);
  assert.equal(registry.size, 0);
});

test("texture-registry: 空の clear は通知しない", () => {
  const registry = createTextureRegistry();
  let calls = 0;
  registry.subscribe(() => { calls += 1 });
  registry.clear();
  assert.equal(calls, 0);
});

test("texture-registry: clear 後も textureKey を再利用しない(ABA 防止)", () => {
  const registry = createTextureRegistry();
  registry.register({});
  registry.register({});
  registry.clear();
  assert.equal(registry.has("t1"), false);
  assert.equal(registry.get("t2"), undefined);
  assert.equal(registry.size, 0);
  assert.equal(registry.register({}), "t3");
});

test("texture-registry: 購読解除した listener は clear で呼ばれない", () => {
  const registry = createTextureRegistry();
  registry.register({});
  let calls = 0;
  const unsubscribe = registry.subscribe(() => { calls += 1 });
  unsubscribe();
  registry.clear();
  assert.equal(calls, 0);
});

test("texture-registry: 通知中のsubscribeは次回から有効(スナップショット反復)", () => {
  const registry = createTextureRegistry();
  const calls = [];
  registry.subscribe(() => {
    calls.push("a");
    registry.subscribe(() => { calls.push("late") });
  });
  registry.register({});
  assert.deepEqual(calls, ["a"], "当該回の通知には新規購読者は含まれない");
  registry.register({});
  assert.deepEqual(calls, ["a", "a", "late"], "次回の通知からは呼ばれる");
});

test("texture-registry: 同一リスナーの二重subscribeは1回分の通知になる(Setの性質)", () => {
  const registry = createTextureRegistry();
  let calls = 0;
  const listener = () => { calls += 1 };
  const unsubscribe = registry.subscribe(listener);
  registry.subscribe(listener);
  registry.register({});
  assert.equal(calls, 1);
  unsubscribe();
  registry.register({});
  assert.equal(calls, 1, "片方の購読解除で登録自体が消える");
});

test("texture-registry: listener が関数でないものは dev で拒否する", () => {
  const registry = createTextureRegistry();
  assert.throws(() => registry.subscribe(42), /listener must be a function/);
  assert.throws(() => registry.subscribe(undefined), /listener must be a function/);
});

test("texture-registry: APIオブジェクトは凍結される", () => {
  const registry = createTextureRegistry();
  assert.equal(Object.isFrozen(registry), true);
});

test("texture-registry: listener の例外が register の戻り値と後続の通知を壊さない", () => {
  // 再投出はプロセスの uncaughtException になる為、node:test の管理下では観測できない
  // (test runner が非同期の例外をファイル単位の失敗にする)。子プロセスで確認する。
  const moduleUrl = new URL("../src/texture-registry.mjs", import.meta.url).href;
  const script = `
import { createTextureRegistry } from ${JSON.stringify(moduleUrl)};
const registry = createTextureRegistry();
registry.subscribe(() => { throw new Error("listener boom") });
registry.subscribe(() => { console.log("notified: second") });
process.on("uncaughtException", (error) => {
  console.log("rethrow: " + error.message);
  process.exit(0);
});
console.log("key: " + registry.register({}));
`;
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
  assert.match(stdout, /^key: t1$/m, "例外があっても register は key を返す");
  assert.match(stdout, /^notified: second$/m, "後続の listener へ通知する");
  assert.match(stdout, /^rethrow: listener boom$/m, "例外は握り潰さず非同期に再投出する");
});
