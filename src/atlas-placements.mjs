// アトラスページ内の配置台帳(textureKey -> ページ内ピクセル矩形)。
//
// パッカー(createAtlasPacker)の確保/解放と placements の対応表を 1 つにまとめ、
// 配置 / 解放 / 取り出し(矩形・UV)を textureKey で行う。GPU / DOM / backend に
// 依存しない為、WebGPU と WebGL2 が同じ台帳を使える。
//
// NB: 再パックは「新しいページ用の別パッカーで計画してから採用する」為、
//     計画結果を差し替える adoptPacker / 計画済み矩形を登録する adoptRect を持つ
//     (計画と確定を分ける事で、旧ページを描画に使いながら新ページを作れる)。
//     adoptPacker は空の台帳でだけ、ページ仕様(pageSize / padding)が一致する時に使える。
//
// NB: 配置(登録)はアップロードに先行する。アップロード先の座標とサイズを確定させるのが
//     この台帳の役割であり、「アップロード成功後に登録する」事はできない。台帳の entry は
//     「予約済み領域」を意味し、アップロード完了を意味しない。アップロードに失敗したentryは、
//     そのページを描画に使えるようにする前に free() で返却する事が呼び出し側の責務である。
//     adoptRect も同じ規則であり、アップロード前に登録してよい(R2形式)。
//     adoptRect は保守する矩形の所有(packer.has)・形状・ページ内境界を検査する為、
//     計画側で確保した矩形だけを登録でき、重なりの検査は計画側(パッカー)の責務である。
//
// NB: 同一 textureKey の二重登録(place / adoptRect)では領域を二重確保しない
//     (place はnull、adoptRect はfalse)。
//     台帳の pageSize / padding は生成時に固定した値であり、パッカーのプロパティを
//     動的に参照しない為、パッカー側の書換えや差し替えでUVがずれる事はない。
//
// NB: uvRect は左上原点の正規化 [u0, v0, u1, v1]。y 反転はアップロード側の責務
//     (WebGL2 の UNPACK_FLIP_Y_WEBGL 等)なのでここへ持ち込まない。
//
// NB: 検証の分類はモジュールごとに異なる前提で書く:
//     - textureKey が string である事は型検査であり、dev で通れば prod でも通る為 dev専用assert。
//     - adoptPacker / adoptRect の前提(形・一致・所有・境界)は、計画が世代等の計算結果で
//       prod 実データでのみずれる為、assertにせず常時throwする。

import * as IsDev from "@tir.jp/is-dev";

import { createAtlasPacker } from "./atlas-packer.mjs";
import { DEFAULT_PADDING } from "./constants.mjs";

export const createAtlasPlacements = (params = {}) => {
  const { pageSize, padding = DEFAULT_PADDING } = params;
  if (IsDev.isDev) { IsDev.assertOnlyValidParams2(params, ["pageSize", "padding"]) }
  // pageSize / padding の値の検証と設定の可否はパッカー生成側が単一情報源(常時throw)であり、
  // ここでは二重に検証しない。
  let packer = createAtlasPacker({ pageSize, padding });
  const entries = new Map();

  const assertKeyIsString = (textureKey) => {
    if (IsDev.isDev) {
      IsDev.assert(typeof textureKey === "string", "atlas placements: textureKey must be a string");
    }
  };

  // 配置に成功した時だけ台帳へ登録する(失敗時は何も変えない)。
  // 既存キーの再配置は旧領域を解放しないまま二重確保する事になる為に拒否する(null)。
  const place = (textureKey, width, height) => {
    assertKeyIsString(textureKey);
    if (entries.has(textureKey)) { return null }
    const rect = packer.place(width, height);
    if (!rect) { return null }
    entries.set(textureKey, rect);
    return rect;
  };

  // 再パックの計画で作ったパッカーを採用する(以降の解放はこのパッカーへ返す)。
  // 空の台帳でだけ採用できる(新しいパッカーは旧ページの領域を知らない為)。
  // ページ仕様の一致も確認する(サイズ・パディングが違うと UV とセルが狂う)。
  // 前提は常時throwする(assertの外): 計画パッカーの不一致は世代依存であり、prod実データで初めて起きうる。
  const adoptPacker = (nextPacker) => {
    if (
      typeof nextPacker?.place !== "function"
      || typeof nextPacker?.free !== "function"
      || typeof nextPacker?.has !== "function"
    ) {
      throw new Error("atlas placements: packer must be an atlas packer");
    }
    if (entries.size !== 0) {
      throw new Error("atlas placements: adoptPacker requires an empty placement ledger");
    }
    if (nextPacker.pageSize !== pageSize) {
      throw new Error("atlas placements: packer pageSize must match the page size");
    }
    if (nextPacker.padding !== padding) {
      throw new Error("atlas placements: packer padding must match the page padding");
    }
    packer = nextPacker;
  };

  // 計画済みの矩形を登録する(アップロード前に呼んでよい。領域は計画側で確保済みであり、
  // アップロードに失敗した分は描画前にfree()で返す事)。
  // 戻り値は登録できたかどうか。既に登録済みのキーは二重確保を避ける為にfalseを返す。
  // 矩形は採用中のパッカーが発行した凍結済み矩形でなければならず、形状と境界も検査する。
  // これらの前提は常時throwする: 計画とページの不一致は世代依存であり、prod実データで初めて起きうる。
  const adoptRect = (textureKey, rect) => {
    assertKeyIsString(textureKey);
    if (entries.has(textureKey)) { return false }
    if (rect === null || typeof rect !== "object") {
      throw new Error("atlas placements: rect must be an object");
    }
    const { x, y, w, h } = rect;
    if (
      !Number.isFinite(x) || !Number.isFinite(y)
      || !Number.isFinite(w) || !Number.isFinite(h)
      || w <= 0 || h <= 0
      || x < 0 || y < 0 || x + w > pageSize || y + h > pageSize
    ) {
      throw new Error("atlas placements: rect must be a finite rectangle inside the page");
    }
    if (!packer.has(rect)) {
      throw new Error("atlas placements: rect must belong to the adopted packer");
    }
    entries.set(textureKey, rect);
    return true;
  };

  // 冪等(未配置は false)
  const free = (textureKey) => {
    const rect = entries.get(textureKey);
    if (!rect) { return false }
    entries.delete(textureKey);
    packer.free(rect);
    return true;
  };

  // 登録されていない textureKey の領域をまとめて返す(解除の追従)。
  // hasTexture はレジストリ相当の述語(textureKey を受けて boolean を返す)
  const releaseMissing = (hasTexture) => {
    if (IsDev.isDev) {
      IsDev.assert(typeof hasTexture === "function", "atlas placements: hasTexture must be a function");
    }
    // free は entries を書き換える為、対象を先に集めてから解放する
    // (列挙中に entries を書き換えないので、解放で縮んでも列挙に影響しない)
    const stale = [];
    for (const key of entries.keys()) {
      if (!hasTexture(key)) { stale.push(key) }
    }
    let released = 0;
    for (const key of stale) {
      free(key);
      released += 1;
    }
    return released;
  };

  return Object.freeze({
    place,
    adoptPacker,
    adoptRect,
    free,
    releaseMissing,
    // 台帳と採用中パッカーの配置を全て解放する(ページの作り直しはオブジェクト交換でもよいが、
    // 同一台帳を使い回したい場合に使う)
    clear: () => {
      entries.clear();
      packer.clear();
    },
    has: (textureKey) => entries.has(textureKey),
    // 登録済みキー一覧のスナップショット(新しい配列)
    keys: () => [...entries.keys()],
    // [textureKey, rect] の反復。反復開始時点のスナップショットに対して行う為、
    // 反復中の台帳の変更は反復中の結果に影響しない
    *[Symbol.iterator]() { yield* Array.from(entries) },
    // 内部の凍結矩形そのものを返す(書き換えても壊れない為の凍結は配置時に済んでいる)。
    // 未配置はnull。
    rect: (textureKey) => entries.get(textureKey) ?? null,
    // 左上原点の正規化 [u0, v0, u1, v1](未配置はnull)
    uvRect: (textureKey) => {
      const rect = entries.get(textureKey);
      if (!rect) { return null }
      return Object.freeze([
        rect.x / pageSize,
        rect.y / pageSize,
        (rect.x + rect.w) / pageSize,
        (rect.y + rect.h) / pageSize,
      ]);
    },
    get pageSize() { return pageSize },
    get padding() { return padding },
    get count() { return entries.size },
  });
};
