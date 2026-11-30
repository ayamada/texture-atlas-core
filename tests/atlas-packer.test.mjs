// アトラスパッカー(MaxRects)のunitテスト。
// 非自明なロジックの為、ランダムなplace/freeでも「重ならない・ページ内・解放後は全解放できる」を検証する。
import { test } from "node:test";
import assert from "node:assert/strict";

import { createAtlasPacker } from "../src/atlas-packer.mjs";

const rectsOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const mulberry32 = (seed) => () => {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test("atlas-packer: size/paddingの検証", () => {
  assert.throws(() => createAtlasPacker({ size: 0 }), /size/);
  assert.throws(() => createAtlasPacker({ size: 4.5 }), /size/);
  assert.throws(() => createAtlasPacker({ size: 8, padding: -1 }), /padding/);
  assert.throws(() => createAtlasPacker({ size: 8, padding: 1.5 }), /padding/);
});

test("atlas-packer: 未知のパラメータは dev で拒否する", () => {
  // 検証は @tir.jp/is-dev の assertOnlyValidParams2(dev専用)
  assert.throws(() => createAtlasPacker({ size: 8, sise: 8 }), /found invalid parameters/);
});

test("atlas-packer: 周囲1pxパディング付きで左上から置く", () => {
  const packer = createAtlasPacker({ size: 8, padding: 1 });
  assert.deepEqual(packer.place(4, 4), { x: 1, y: 1, w: 4, h: 4 });
  assert.equal(packer.count, 1);
  // cell(6x6)を除いた端の2px幅/高さにはもう入らない
  assert.equal(packer.place(4, 4), null);
  // ページちょうど(パディング除く最大)は置ける
  const full = createAtlasPacker({ size: 8, padding: 1 });
  assert.deepEqual(full.place(6, 6), { x: 1, y: 1, w: 6, h: 6 });
  assert.equal(full.place(1, 1), null);
  assert.equal(full.place(7, 7), null);
});

test("atlas-packer: free後はdirty時に空きリストを再構築して再利用する", () => {
  const packer = createAtlasPacker({ size: 16, padding: 1 });
  const a = packer.place(14, 14);
  assert.deepEqual(a, { x: 1, y: 1, w: 14, h: 14 });
  assert.equal(packer.place(14, 14), null);
  assert.equal(packer.free(a), true);
  assert.equal(packer.count, 0);
  // 空きリストはstaleだが、再構築して同じ場所へ置ける
  const b = packer.place(14, 14);
  assert.deepEqual(b, { x: 1, y: 1, w: 14, h: 14 });
});

test("atlas-packer: freeはidentityで照合し、二重解放はfalse", () => {
  const packer = createAtlasPacker({ size: 16, padding: 1 });
  const a = packer.place(4, 4);
  assert.equal(packer.free({ ...a }), false);
  assert.equal(packer.free(a), true);
  assert.equal(packer.free(a), false);
});

test("atlas-packer: 同じ手順なら決定的な結果になる", () => {
  const run = () => {
    const packer = createAtlasPacker({ size: 32, padding: 1 });
    const rng = mulberry32(42);
    const rects = [];
    for (let i = 0; i < 50; i++) {
      const rect = packer.place(1 + Math.floor(rng() * 10), 1 + Math.floor(rng() * 10));
      if (rect) { rects.push(rect) }
    }
    return rects;
  };
  assert.deepEqual(run(), run());
});

test("atlas-packer: ランダムplace/freeでも重なりの無い正しい配置を保つ", () => {
  const size = 64;
  const packer = createAtlasPacker({ size, padding: 1 });
  const rng = mulberry32(1234);
  const live = [];
  for (let i = 0; i < 3000; i++) {
    if (live.length > 0 && rng() < 0.4) {
      const index = Math.floor(rng() * live.length);
      assert.equal(packer.free(live[index]), true);
      live.splice(index, 1);
    } else {
      const rect = packer.place(1 + Math.floor(rng() * 20), 1 + Math.floor(rng() * 20));
      if (rect) {
        assert.ok(rect.x >= 1 && rect.y >= 1, "左/上のパディングを確保する");
        assert.ok(rect.x + rect.w <= size - 1 && rect.y + rect.h <= size - 1, "右/下のパディングを確保する");
        for (const other of live) {
          assert.equal(rectsOverlap(rect, other), false, "配置済みセルと重ならない");
        }
        live.push(rect);
      }
    }
    assert.equal(packer.count, live.length);
  }
  // 全部解放したら、ページいっぱいの1枚が置ける(空きリスト再構築の検証)
  for (const rect of live.splice(0)) { packer.free(rect) }
  assert.deepEqual(packer.place(size - 2, size - 2), { x: 1, y: 1, w: size - 2, h: size - 2 });
});

test("atlas-packer: 非整数・0以下の寸法は dev で拒否する", () => {
  const packer = createAtlasPacker({ size: 8, padding: 1 });
  assert.throws(() => packer.place(0, 4), /width must be a positive integer/);
  assert.throws(() => packer.place(4.5, 4), /width must be a positive integer/);
  assert.throws(() => packer.place(Number.NaN, 4), /width must be a positive integer/);
  assert.throws(() => packer.place(4, -1), /height must be a positive integer/);
  assert.equal(packer.count, 0);
});
