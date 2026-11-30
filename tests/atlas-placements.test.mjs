// 配置台帳(createAtlasPlacements)の unit。
// ページ内の確保/解放/取り出しと、再パック計画の採用(adoptPacker / adoptRect)を固定する。
import { test } from "node:test";
import assert from "node:assert/strict";

import { createAtlasPacker } from "../src/atlas-packer.mjs";
import { createAtlasPlacements } from "../src/atlas-placements.mjs";

test("atlas-placements: 配置した矩形と正規化 UV を返し、free で領域を返す", () => {
  const placements = createAtlasPlacements({ size: 64, padding: 1 });
  assert.deepEqual(placements.place("t1", 4, 4), { x: 1, y: 1, w: 4, h: 4 });
  assert.equal(placements.count, 1);
  assert.equal(placements.has("t1"), true);
  assert.equal(placements.size, 64);
  assert.equal(placements.padding, 1);
  assert.deepEqual(placements.uvRect("t1"), [1 / 64, 1 / 64, 5 / 64, 5 / 64]);
  assert.equal(placements.free("t1"), true);
  assert.equal(placements.free("t1"), false, "free は冪等");
  assert.equal(placements.rect("t1"), undefined);
  assert.equal(placements.uvRect("t1"), undefined);
  assert.equal(placements.count, 0);
});

test("atlas-placements: rect は複製を返し、書き換えても台帳は壊れない", () => {
  const placements = createAtlasPlacements({ size: 64, padding: 1 });
  placements.place("t1", 4, 4);
  const copy = placements.rect("t1");
  assert.equal(Object.isFrozen(copy), true);
  assert.throws(() => { copy.x = 99 }, TypeError);
  assert.equal(placements.rect("t1").x, 1);
  assert.deepEqual(placements.uvRect("t1"), [1 / 64, 1 / 64, 5 / 64, 5 / 64]);
});

test("atlas-placements: 収まらない時は登録しない(パディングも含めて判定する)", () => {
  const placements = createAtlasPlacements({ size: 16, padding: 1 });
  assert.equal(placements.place("big", 15, 15), undefined, "15+1*2 > 16");
  assert.equal(placements.has("big"), false);
  assert.equal(placements.count, 0);
  assert.ok(placements.place("ok", 14, 14), "14+1*2 = 16 は収まる");
});

test("atlas-placements: releaseMissing は登録の無くなった領域だけをまとめて返す", () => {
  const placements = createAtlasPlacements({ size: 64, padding: 1 });
  placements.place("t1", 4, 4);
  placements.place("t2", 4, 4);
  placements.place("t3", 4, 4);
  const alive = new Set(["t1"]);
  // 2件以上をまとめて返しても列挙が縮みに影響されない事を固定する
  assert.equal(placements.releaseMissing((key) => alive.has(key)), 2);
  assert.equal(placements.has("t1"), true);
  assert.equal(placements.has("t2"), false);
  assert.equal(placements.has("t3"), false);
  assert.equal(placements.count, 1);
});

test("atlas-placements: 再パック計画のパッカーと矩形を採用できる", () => {
  const planPacker = createAtlasPacker({ size: 16, padding: 1 });
  const plannedRect = planPacker.place(8, 8);
  assert.deepEqual(plannedRect, { x: 1, y: 1, w: 8, h: 8 });

  const placements = createAtlasPlacements({ size: 16, padding: 1 });
  placements.adoptPacker(planPacker);
  placements.adoptRect("t1", plannedRect);
  assert.deepEqual(placements.rect("t1"), plannedRect);
  assert.equal(placements.count, 1);
  // 採用した領域は計画側のパッカーで塞がっている
  assert.equal(placements.place("t2", 8, 8), undefined);
  // free は採用したパッカーへ返す為、同じ大きさを置き直せる
  assert.equal(placements.free("t1"), true);
  assert.ok(placements.place("t3", 8, 8));
});

test("atlas-placements: 同じ textureKey の二重 place は領域を変えずに undefined を返す", () => {
  const placements = createAtlasPlacements({ size: 16, padding: 1 });
  assert.deepEqual(placements.place("k", 4, 4), { x: 1, y: 1, w: 4, h: 4 });
  assert.equal(placements.place("k", 4, 4), undefined, "既存キーは同じ領域を二重に確保しない");
  assert.equal(placements.count, 1);
  assert.deepEqual(placements.rect("k"), { x: 1, y: 1, w: 4, h: 4 });
  // 2 回目が領域を消費していないので、解放後はページ全体が使える
  assert.equal(placements.free("k"), true);
  assert.ok(placements.place("z", 14, 14));
});

test("atlas-placements: place の戻り値は凍結され、書き換えても台帳は壊れない", () => {
  const placements = createAtlasPlacements({ size: 64, padding: 1 });
  const rect = placements.place("t1", 4, 4);
  assert.equal(Object.isFrozen(rect), true);
  assert.throws(() => { rect.w = 14 }, TypeError);
  assert.deepEqual(placements.rect("t1"), { x: 1, y: 1, w: 4, h: 4 });
  assert.deepEqual(placements.uvRect("t1"), [1 / 64, 1 / 64, 5 / 64, 5 / 64]);
  // 凍結しても identity 照合の free は使える
  assert.equal(placements.free("t1"), true);
});

test("atlas-placements: adoptPacker は空の台帳でだけ受理する", () => {
  const placements = createAtlasPlacements({ size: 16, padding: 1 });
  placements.place("t1", 4, 4);
  assert.throws(() => placements.adoptPacker(createAtlasPacker({ size: 16, padding: 1 })), /empty/);
  assert.equal(placements.has("t1"), true, "拒否しても台帳を変えない");
  assert.equal(placements.count, 1);
});

test("atlas-placements: adoptPacker は size / padding の不一致を拒否する", () => {
  const placements = createAtlasPlacements({ size: 16, padding: 1 });
  assert.throws(() => placements.adoptPacker(createAtlasPacker({ size: 64, padding: 1 })), /size/);
  assert.throws(() => placements.adoptPacker(createAtlasPacker({ size: 16, padding: 0 })), /padding/);
  assert.equal(placements.size, 16);
  assert.equal(placements.padding, 1);
  assert.equal(placements.count, 0);
});

test("atlas-placements: adoptPacker / adoptRect は不正な入力を拒否する", () => {
  // 検証は @tir.jp/is-dev の assert(dev専用)
  const placements = createAtlasPlacements({ size: 16, padding: 1 });
  assert.throws(() => placements.adoptPacker({}), /packer must be an atlas packer/);
  assert.throws(() => placements.adoptPacker(undefined), /packer must be an atlas packer/);
  assert.throws(() => placements.adoptRect("t1", null), /rect must be an object/);
});

test("atlas-placements: 未知のパラメータは dev で拒否する", () => {
  assert.throws(() => createAtlasPlacements({ size: 16, pad: 1 }), /found invalid parameters/);
});
