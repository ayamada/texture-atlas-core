// アップロード寸法の決定(getScaledDims)。
//
// グローバル縮小率(scale)とページ上限から、実際にアップロードする寸法を決める。
// ページに収まらないソースは、そのテクスチャだけ倍々に縮小して収める(fitScale)。
// 純粋な計算なので WebGPU / WebGL2 で共有できる。
//
// NB: pageSize は呼び出し側(backend)のページ仕様として渡す。padding はセルの上下左右に
//     入る寸法で、既定は 1(createAtlasPacker / createAtlasPlacements と同じ透明デッドゾーン)。
//     デッドゾーンを使わない場合は padding: 0 を明示する。maxScale は倍々縮小の打ち止め上限で、
//     返る scale は maxScale を超えない(初期 scale が超える場合も丸める)。
//
// NB: 引数の検証は常時throwする。寸法やscaleはDOMから読んだ値やホスト側の計算結果であり、
//     dev テストでは現れず prod 実データでのみ壊れうる(NaN / Infinity / 0)。assert(dev専用)にすると
//     prod では縮小ループが終わらなかったりNaN寸法が返ったりする為、assertにせず常時throwする。
//     未知パラメータの検査だけはキー綴り(コード由来)の為、dev専用のassertOnlyValidParams2でよい。

import * as IsDev from "@tir.jp/is-dev";

import { DEFAULT_MAX_SCALE, DEFAULT_PADDING } from "./constants.mjs";

export const getScaledDims = (params = {}) => {
  const { width, height, scale = 1, pageSize, padding = DEFAULT_PADDING, maxScale = DEFAULT_MAX_SCALE } = params;
  if (IsDev.isDev) {
    IsDev.assertOnlyValidParams2(params, ["width", "height", "scale", "pageSize", "padding", "maxScale"]);
  }
  const invalid = (message) => { throw new Error(`getScaledDims: ${message}`) };
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)) {
    invalid("width and height must be positive numbers");
  }
  if (!(Number.isFinite(scale) && scale > 0)) { invalid("scale must be a positive number") }
  if (!Number.isInteger(pageSize) || pageSize <= 0) { invalid("pageSize must be a positive integer") }
  if (!(Number.isInteger(padding) && padding >= 0)) { invalid("padding must be a non-negative integer") }
  // 1px のソース + 両側のパディングも入らない設定は、倍々に縮小しても収まらず
  // 「収まらない寸法」を黙って返す事になる為に拒否する
  if (!(pageSize > padding * 2)) { invalid("pageSize must be greater than padding * 2") }
  if (!(Number.isFinite(maxScale) && maxScale >= 1)) { invalid("maxScale must be a number >= 1") }

  // maxScale は上限なので、初期値がそれを超える呼び出しは丸める(収まる場合も超えない)
  let current = Math.min(scale, maxScale);
  let scaledW = Math.max(1, Math.ceil(width / current));
  let scaledH = Math.max(1, Math.ceil(height / current));
  // パディングは配置セルの上下左右に入る為、2 倍して比較する
  while (
    (scaledW + padding * 2 > pageSize || scaledH + padding * 2 > pageSize)
    && current < maxScale
  ) {
    // 最後の試行は maxScale に丸める(倍にすると上限を超える)。
    // 上限が 2 のべきでない時も、超えない範囲で maxScale まで縮小を試す
    current = Math.min(current * 2, maxScale);
    scaledW = Math.max(1, Math.ceil(width / current));
    scaledH = Math.max(1, Math.ceil(height / current));
  }
  const fits = scaledW + padding * 2 <= pageSize && scaledH + padding * 2 <= pageSize;
  return Object.freeze({ scale: current, scaledW, scaledH, fits });
};
