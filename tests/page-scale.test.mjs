// 縮小寸法の決定(getScaledDims)の unit。
// 等倍 / 倍々縮小 / 上限での打ち切り / 入力検証を固定する(縮小ループが終わらない退行を防ぐ)。
import { test } from "node:test";
import assert from "node:assert/strict";

import { getScaledDims } from "../src/page-scale.mjs";

test("getScaledDims: 収まる時は scale を変えずに切り上げ寸法を返す", () => {
  assert.deepEqual(
    getScaledDims({ width: 100, height: 50, pageSize: 256, padding: 1 }),
    { scale: 1, scaledW: 100, scaledH: 50 },
  );
  assert.deepEqual(
    getScaledDims({ width: 7, height: 3, scale: 2, pageSize: 256 }),
    { scale: 2, scaledW: 4, scaledH: 2 },
  );
});

test("getScaledDims: 既定の padding は 1(透明デッドゾーン)として扱う", () => {
  // 既定 (padding=1) ではセルが 2px 大きい為、padding=0 なら収まる幅も縮小される
  assert.deepEqual(
    getScaledDims({ width: 255, height: 1, pageSize: 256 }),
    { scale: 2, scaledW: 128, scaledH: 1 },
  );
  // 明示的に 0 を渡せばデッドゾーンを使わずに収まる(意図的な opt-out)
  assert.deepEqual(
    getScaledDims({ width: 255, height: 1, pageSize: 256, padding: 0 }),
    { scale: 1, scaledW: 255, scaledH: 1 },
  );
});

test("getScaledDims: ページに収まらないソースは倍々に縮小する", () => {
  assert.deepEqual(
    getScaledDims({ width: 300, height: 10, pageSize: 256, padding: 1 }),
    { scale: 2, scaledW: 150, scaledH: 5 },
  );
  // パディングは配置セルの上下左右に入る為、幅 15 は 15+2 > 16 で縮小される
  assert.deepEqual(
    getScaledDims({ width: 15, height: 15, pageSize: 16, padding: 1 }),
    { scale: 2, scaledW: 8, scaledH: 8 },
  );
});

test("getScaledDims: maxScale で打ち切る(無限ループしない)", () => {
  assert.deepEqual(
    getScaledDims({ width: 100000, height: 100000, pageSize: 8, maxScale: 4 }),
    { scale: 4, scaledW: 25000, scaledH: 25000 },
  );
});

test("getScaledDims: 縮小結果は最低 1px", () => {
  assert.deepEqual(
    getScaledDims({ width: 3, height: 1, scale: 8, pageSize: 256 }),
    { scale: 8, scaledW: 1, scaledH: 1 },
  );
});

test("getScaledDims: 不正な入力は dev で Error", () => {
  const base = { width: 10, height: 10, pageSize: 16 };
  assert.throws(() => getScaledDims({ ...base, scale: 0 }), /scale/);
  assert.throws(() => getScaledDims({ ...base, scale: Number.NaN }), /scale/);
  assert.throws(() => getScaledDims({ ...base, width: 0 }), /width and height/);
  assert.throws(() => getScaledDims({ ...base, height: -1 }), /width and height/);
  assert.throws(() => getScaledDims({ width: 10, height: 10, pageSize: 0 }), /pageSize/);
  assert.throws(() => getScaledDims({ ...base, padding: -1 }), /padding/);
  assert.throws(() => getScaledDims({ ...base, maxScale: 0 }), /maxScale/);
  assert.throws(() => getScaledDims({ width: 10, height: 10 }), /pageSize/, "pageSize は必須");
});

test("getScaledDims: 1px も入らない設定は dev で Error", () => {
  // pageSize <= padding * 2 では、倍々に縮小しても収まらない寸法を返してしまう
  assert.throws(() => getScaledDims({ width: 10, height: 10, pageSize: 2, padding: 1 }), /pageSize must be greater/);
  assert.throws(() => getScaledDims({ width: 10, height: 10, pageSize: 3, padding: 2 }), /pageSize must be greater/);
  // 1px がちょうど収まる設定は許す
  assert.deepEqual(
    getScaledDims({ width: 10, height: 10, pageSize: 3, padding: 1 }),
    { scale: 16, scaledW: 1, scaledH: 1 },
  );
});

test("getScaledDims: 未知のパラメータは dev で拒否する", () => {
  // 検証は @tir.jp/is-dev の assertOnlyValidParams2(dev専用)
  assert.throws(
    () => getScaledDims({ width: 10, height: 10, pageSize: 16, scalee: 2 }),
    /found invalid parameters/,
  );
});
