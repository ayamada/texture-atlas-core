// 矩形演算(rect-ops)の unit。
// 分割・含包除去の不変条件を直接固定する:
// - 結果の矩形は元の矩形の和集合の内側にあり、差し引いたcellとは重ならない
// - 元の和集合からcellを除いた領域は結果の和集合と一致する(グリッドで全域を確認)
// - 結果同士に含包関係は残っていない(最大矩形の表現)
// - 結果は元の範囲外の領域を含まない
import { test } from "node:test";
import assert from "node:assert/strict";

import { containsRect, rectsOverlap, subtractCellAndPrune } from "../src/rect-ops.mjs";

const inside = (rect, x, y) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;

const assertCoverage = (rects, cell) => {
  const result = subtractCellAndPrune(rects, cell);
  const maxX = Math.max(...rects.map((r) => r.x + r.w), cell.x + cell.w);
  const maxY = Math.max(...rects.map((r) => r.y + r.h), cell.y + cell.h);
  for (let y = 0; y < maxY; y += 1) {
    for (let x = 0; x < maxX; x += 1) {
      const expected = rects.some((r) => inside(r, x, y)) && !inside(cell, x, y);
      const actual = result.some((r) => inside(r, x, y));
      assert.equal(actual, expected, `cover(${x},${y})`);
    }
  }
  for (const rect of result) {
    assert.ok(rect.w > 0 && rect.h > 0, "空矩形を含まない");
    assert.equal(rectsOverlap(rect, cell), false, "差し引いたcellと重ならない");
    for (const other of result) {
      if (other !== rect) {
        assert.equal(containsRect(other, rect) && other !== rect && (other.x !== rect.x || other.y !== rect.y || other.w !== rect.w || other.h !== rect.h), false, "含包関係が残っていない");
      }
    }
  }
  return result;
};

test("rect-ops: containsRect / rectsOverlap", () => {
  assert.equal(containsRect({ x: 0, y: 0, w: 10, h: 10 }, { x: 2, y: 2, w: 3, h: 3 }), true);
  assert.equal(containsRect({ x: 2, y: 2, w: 3, h: 3 }, { x: 0, y: 0, w: 10, h: 10 }), false);
  assert.equal(containsRect({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }), true, "自分自身を含む");
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 4, h: 4 }, { x: 4, y: 0, w: 4, h: 4 }), false, "辺で接するだけなら重ならない");
  assert.equal(rectsOverlap({ x: 0, y: 0, w: 4, h: 4 }, { x: 3, y: 0, w: 4, h: 4 }), true);
});

test("rect-ops: 中央のcellを除くと4辺に分割され領域が一致する", () => {
  assertCoverage([{ x: 0, y: 0, w: 16, h: 16 }], { x: 4, y: 4, w: 6, h: 6 });
});

test("rect-ops: 角のcell / 端のcellでも領域が一致する", () => {
  assertCoverage([{ x: 0, y: 0, w: 16, h: 16 }], { x: 0, y: 0, w: 6, h: 6 });
  assertCoverage([{ x: 0, y: 0, w: 16, h: 16 }], { x: 10, y: 10, w: 6, h: 6 });
  assertCoverage([{ x: 0, y: 0, w: 16, h: 16 }], { x: 0, y: 7, w: 16, h: 2 });
});

test("rect-ops: 重なり合う最大矩形の列からcellを除いても領域が一致する", () => {
  const maximal = [
    { x: 0, y: 0, w: 16, h: 10 },
    { x: 0, y: 0, w: 10, h: 16 },
    { x: 6, y: 6, w: 10, h: 10 },
  ];
  assertCoverage(maximal, { x: 3, y: 3, w: 5, h: 5 });
  assertCoverage(maximal, { x: 8, y: 0, w: 8, h: 16 });
});

test("rect-ops: cellが全体を覆うと空になる", () => {
  assert.deepEqual(subtractCellAndPrune([{ x: 0, y: 0, w: 8, h: 8 }], { x: 0, y: 0, w: 8, h: 8 }), []);
});
