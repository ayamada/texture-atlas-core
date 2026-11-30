// アトラスページ内の配置台帳(textureKey -> ページ内ピクセル矩形)。
//
// パッカー(createAtlasPacker)の確保/解放と placements の対応表を 1 つにまとめ、
// 配置 / 解放 / 取り出し(矩形・UV)を textureKey で行う。GPU / DOM / backend に
// 依存しない為、WebGPU と WebGL2 が同じ台帳を使える。
//
// NB: 再パックは「新しいページ用の別パッカーで計画してから採用する」為、
//     計画結果を差し替える adoptPacker / 計画済み矩形を登録する adoptRect を持つ
//     (計画と確定を分ける事で、旧ページを描画に使いながら新ページを作れる)。
//     adoptPacker は空の台帳でだけ、ページ仕様(size / padding)が一致する時に使える。
//     adoptRect は重なりの検査をしない(計画側が検査済みである事が前提)。
//
// NB: 同一 textureKey の place は、旧領域を解放しないまま二重確保する事になる為に
//     失敗(undefined)として扱い、台帳もパッカーも変えない。
//     台帳の size / padding はパッカーの値を返す(単一情報源)。
//
// NB: uvRect は左上原点の正規化 [u0, v0, u1, v1]。y 反転はアップロード側の責務
//     (WebGL2 の UNPACK_FLIP_Y_WEBGL 等)なのでここへ持ち込まない。
//
// NB: 引数の検証は `@tir.jp/is-dev` の assert(dev専用)。prodビルドでは除去される前提で、
//     呼び出し側は正常な台帳 / パッカー / 矩形を保証する。

import * as IsDev from "@tir.jp/is-dev";

import { createAtlasPacker } from "./atlas-packer.mjs";

export const createAtlasPlacements = (params = {}) => {
  const { size, padding = 1 } = params;
  if (IsDev.isDev) { IsDev.assertOnlyValidParams2(params, ["size", "padding"]) }
  let packer = createAtlasPacker({ size, padding });
  const entries = new Map();

  // 配置に成功した時だけ台帳へ登録する(失敗時は何も変えない)。
  // 既存キーの再配置は旧領域を解放しないまま二重確保する事になる為に拒否する。
  const place = (textureKey, width, height) => {
    if (entries.has(textureKey)) { return undefined }
    const rect = packer.place(width, height);
    if (!rect) { return undefined }
    entries.set(textureKey, rect);
    return rect;
  };

  // 再パックの計画で作ったパッカーを採用する(以降の解放はこのパッカーへ返す)。
  // 空の台帳でだけ採用できる(新しいパッカーは旧ページの領域を知らない為)。
  // ページ仕様の一致も確認する(サイズ・パディングが違うと UV とセルが狂う)。
  // 台帳の size / padding はパッカーから導く(単一情報源)。
  const adoptPacker = (nextPacker) => {
    if (IsDev.isDev) {
      IsDev.assert(
        typeof nextPacker?.place === "function" && typeof nextPacker?.free === "function",
        "atlas placements: packer must be an atlas packer",
      );
      IsDev.assert(
        entries.size === 0,
        "atlas placements: adoptPacker requires an empty placement ledger",
      );
      IsDev.assert(
        nextPacker.size === packer.size,
        "atlas placements: packer size must match the page size",
      );
      IsDev.assert(
        nextPacker.padding === packer.padding,
        "atlas placements: packer padding must match the page padding",
      );
    }
    packer = nextPacker;
  };

  // 計画済みの矩形を登録する(アップロード成功後に呼ぶ。領域は計画側で確保済み)
  const adoptRect = (textureKey, rect) => {
    IsDev.assert(rect !== null && typeof rect === "object", "atlas placements: rect must be an object");
    entries.set(textureKey, rect);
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

  return {
    place,
    adoptPacker,
    adoptRect,
    free,
    releaseMissing,
    has: (textureKey) => entries.has(textureKey),
    // 呼び出し側が書き換えても台帳が壊れないよう複製を返す
    rect: (textureKey) => {
      const rect = entries.get(textureKey);
      if (!rect) { return undefined }
      return Object.freeze({ x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    },
    // 左上原点の正規化 [u0, v0, u1, v1](未配置は undefined)
    uvRect: (textureKey) => {
      const rect = entries.get(textureKey);
      if (!rect) { return undefined }
      const pageSize = packer.size;
      return [rect.x / pageSize, rect.y / pageSize, (rect.x + rect.w) / pageSize, (rect.y + rect.h) / pageSize];
    },
    get size() { return packer.size },
    get padding() { return packer.padding },
    get count() { return entries.size },
  };
};
