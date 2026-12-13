// 縮小寸法の決定(getScaledDims)の unit。
// 等倍 / 倍々縮小 / 上限での打ち切り / 入力検証を固定する(縮小ループが終わらない退行を防ぐ)。
import { test } from "node:test";
import assert from "node:assert/strict";

import { getScaledDims } from "../src/page-scale.mjs";

test("getScaledDims: 収まる時は scale を変えずに切り上げ寸法を返す", () => {
  assert.deepEqual(
    getScaledDims({ width: 100, height: 50, pageSize: 256, padding: 1 }),
    { scale: 1, scaledW: 100, scaledH: 50, fits: true },
  );
  assert.deepEqual(
    getScaledDims({ width: 7, height: 3, scale: 2, pageSize: 256 }),
    { scale: 2, scaledW: 4, scaledH: 2, fits: true },
  );
});

test("getScaledDims: 既定の padding は 1(透明デッドゾーン)として扱う", () => {
  // 既定 (padding=1) ではセルが 2px 大きい為、padding=0 なら収まる幅も縮小される
  assert.deepEqual(
    getScaledDims({ width: 255, height: 1, pageSize: 256 }),
    { scale: 2, scaledW: 128, scaledH: 1, fits: true },
  );
  // 明示的に 0 を渡せばデッドゾーンを使わずに収まる(意図的な opt-out)
  assert.deepEqual(
    getScaledDims({ width: 255, height: 1, pageSize: 256, padding: 0 }),
    { scale: 1, scaledW: 255, scaledH: 1, fits: true },
  );
});

test("getScaledDims: ページに収まらないソースは倍々に縮小する", () => {
  assert.deepEqual(
    getScaledDims({ width: 300, height: 10, pageSize: 256, padding: 1 }),
    { scale: 2, scaledW: 150, scaledH: 5, fits: true },
  );
  // パディングは配置セルの上下左右に入る為、幅 15 は 15+2 > 16 で縮小される
  assert.deepEqual(
    getScaledDims({ width: 15, height: 15, pageSize: 16, padding: 1 }),
    { scale: 2, scaledW: 8, scaledH: 8, fits: true },
  );
});

test("getScaledDims: maxScale で打ち切る(無限ループしない)", () => {
  // 上限まで縮小しても収まらない場合は fits:false でその寸法を返す
  assert.deepEqual(
    getScaledDims({ width: 100000, height: 100000, pageSize: 8, maxScale: 4 }),
    { scale: 4, scaledW: 25000, scaledH: 25000, fits: false },
  );
});

test("getScaledDims: maxScale は上限として守られる(2 のべき以外)", () => {
  // 最後の倍(2 -> 4)が上限 3 を超えない。3 でも収まらないので 3 で止まる
  assert.deepEqual(
    getScaledDims({ width: 100, height: 100, pageSize: 16, padding: 1, maxScale: 3 }),
    { scale: 3, scaledW: 34, scaledH: 34, fits: false },
  );
  // 上限の 3 で収まる場合は 3(丸めた値も試算に使う)
  assert.deepEqual(
    getScaledDims({ width: 100, height: 100, pageSize: 40, padding: 1, maxScale: 3 }),
    { scale: 3, scaledW: 34, scaledH: 34, fits: true },
  );
  // 上限の手前で収まれば、それ以上は縮小しない(30/2=15 は padding 0 なら収まる)
  assert.deepEqual(
    getScaledDims({ width: 30, height: 30, pageSize: 16, padding: 0, maxScale: 3 }),
    { scale: 2, scaledW: 15, scaledH: 15, fits: true },
  );
});

test("getScaledDims: 初期 scale が maxScale を超える場合は maxScale に丸める", () => {
  // ループ先頭で上限を見る(8x8 / page 256 は scale 8 で収まるが、上限は 4)
  assert.deepEqual(
    getScaledDims({ width: 8, height: 8, scale: 8, pageSize: 256, maxScale: 4 }),
    { scale: 4, scaledW: 2, scaledH: 2, fits: true },
  );
  assert.deepEqual(
    getScaledDims({ width: 10, height: 10, scale: 5, pageSize: 16, maxScale: 4 }),
    { scale: 4, scaledW: 3, scaledH: 3, fits: true },
  );
  // 収まる場合でも上限を超えない(打ち切りは「収まる」より優先する)
  assert.deepEqual(
    getScaledDims({ width: 2, height: 2, scale: 64, pageSize: 256, maxScale: 1 }),
    { scale: 1, scaledW: 2, scaledH: 2, fits: true },
  );
});

test("getScaledDims: 縮小率は maxScale を超えない(全組み合わせの不変条件)", () => {
  // 上限の丸めがドリフトしても、返る scale <= maxScale だけは崩れない事を固定する
  for (const maxScale of [1, 2, 3, 4, 5, 7, 16]) {
    for (const scale of [0.5, 1, 2, 3, 8, 32]) {
      for (const [width, height] of [[1, 1], [7, 3], [15, 15], [100, 50], [300, 10], [100000, 100000]]) {
        const result = getScaledDims({ width, height, scale, pageSize: 16, padding: 1, maxScale });
        const label = JSON.stringify({ width, height, scale, maxScale, result });
        assert.ok(result.scale <= maxScale, `scale が maxScale を超えた: ${label}`);
        assert.ok(result.scale >= Math.min(scale, maxScale), `scale が初期値を下回った: ${label}`);
        assert.deepEqual(
          [result.scaledW, result.scaledH],
          [Math.max(1, Math.ceil(width / result.scale)), Math.max(1, Math.ceil(height / result.scale))],
          `寸法が scale と食い違う: ${label}`,
        );
        const fits = result.scaledW + 2 <= 16 && result.scaledH + 2 <= 16;
        assert.equal(result.fits, fits, `fits が実収まりと食い違う: ${label}`);
        if (!fits) {
          assert.equal(result.scale, maxScale, `収まらないのに maxScale で止まっていない: ${label}`);
        }
      }
    }
  }
});

test("getScaledDims: 縮小結果は最低 1px", () => {
  assert.deepEqual(
    getScaledDims({ width: 3, height: 1, scale: 8, pageSize: 256 }),
    { scale: 8, scaledW: 1, scaledH: 1, fits: true },
  );
});

test("getScaledDims: 不正な入力は Error(常時。prodでも同じ)", () => {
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

test("getScaledDims: 1px も入らない設定は Error", () => {
  // pageSize <= padding * 2 では、倍々に縮小しても収まらない寸法を返してしまう
  assert.throws(() => getScaledDims({ width: 10, height: 10, pageSize: 2, padding: 1 }), /pageSize must be greater/);
  assert.throws(() => getScaledDims({ width: 10, height: 10, pageSize: 3, padding: 2 }), /pageSize must be greater/);
  // 1px がちょうど収まる設定は許す
  assert.deepEqual(
    getScaledDims({ width: 10, height: 10, pageSize: 3, padding: 1 }),
    { scale: 16, scaledW: 1, scaledH: 1, fits: true },
  );
});

test("getScaledDims: 未知のパラメータは dev で拒否する", () => {
  // 検証は @tir.jp/is-dev の assertOnlyValidParams2(dev専用)
  assert.throws(
    () => getScaledDims({ width: 10, height: 10, pageSize: 16, scalee: 2 }),
    /found invalid parameters/,
  );
});

test("getScaledDims: 戻り値は凍結される", () => {
  const result = getScaledDims({ width: 10, height: 10, pageSize: 16 });
  assert.equal(Object.isFrozen(result), true);
});
