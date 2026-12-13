// テクスチャページ用の2D矩形パッカー(MaxRects / Best Short Side Fit)。
//
// - ページ全体を1枚の空き矩形から始め、place()のたびに選択した矩形を
//   配置セル(パディング込み)で分割し、他の空き矩形に完全に含まれるものを除去する
//   (分割・含包除去は rect-ops.mjs に切り出してある)。
// - 空き矩形同士は重なり得る(MaxRectsの「最大矩形」表現)。配置済みセルとは重ならない。
// - free()は空きリストを即時更新せずdirtyフラグを立てるだけ。次のplace()の探索前に、
//   配置済みセルから空きリストを再構築する(dirtyなら探索前に必ず再構築する為、解放した穴は
//   次のplaceで利用でき、BSSFの選択に反映される。再構築は増分経路と同じ分割・含包除去を
//   逐次適用する(別実装を持たない))。
// - 返すrectは「パディングを除いた実画像矩形」。padding=1ならページ端にも1px残る
//   ((0,0)は透明デッドゾーンとして予約される)。呼び出し側の書き換えで内部状態が壊れないよう凍結して返す。
// - 配置に失敗した時はnullを返す(空き無しも不正寸法も同一の失敗として表す。寸法の検証は
//   dev時のみErrorにし、prodではnullに倒す。配置の失敗で配置状態は変えない)。
// - 引数の検証は `@tir.jp/is-dev` の assert(dev専用)と常時throwを併用する。
//   生成時の引数(pageSize / padding)は device 上限のクエリ等の計算結果でありうる為、
//   dev で通っても prod 実データで壊れ得る。よって生成時の値の検証は常時throwにする。
//   未知パラメータとplace()の寸法の型・正負はコード由来の値でありdevで通ればprodでも通る為、dev専用assertでよい。
import * as IsDev from "@tir.jp/is-dev";

import { DEFAULT_PADDING } from "./constants.mjs";
import { subtractCellAndPrune } from "./rect-ops.mjs";

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

export const createAtlasPacker = (params = {}) => {
  const { pageSize, padding = DEFAULT_PADDING } = params;
  if (IsDev.isDev) {
    IsDev.assertOnlyValidParams2(params, ["pageSize", "padding"]);
  }
  // 生成時の値は計算結果でありうる為、assertにせず常時throwする(prodでも壊れた設定を作らない)
  if (!isPositiveInteger(pageSize)) {
    throw new Error("atlas packer: pageSize must be a positive integer");
  }
  if (!(Number.isInteger(padding) && padding >= 0)) {
    throw new Error("atlas packer: padding must be a non-negative integer");
  }
  // 1px のソース + 両側のパディングも入らない設定は、何も置けないパッカーになる
  if (!(pageSize > padding * 2)) {
    throw new Error("atlas packer: pageSize must be greater than padding * 2");
  }

  let freeRects = [{ x: 0, y: 0, w: pageSize, h: pageSize }];
  const placements = [];
  const liveRects = new Set();
  let needsRebuild = false;

  const cellOf = (rect) => ({
    x: rect.x - padding,
    y: rect.y - padding,
    w: rect.w + padding * 2,
    h: rect.h + padding * 2,
  });

  // 配置済みセルから空きリストを作り直す(free()の回収。再構築はplace()の探索前に行う)。
  // 増分経路と同じ分割・含包除去を、ページ全体から逐次適用して積み直す
  const rebuildFreeRects = () => {
    let rects = [{ x: 0, y: 0, w: pageSize, h: pageSize }];
    for (const rect of placements) {
      rects = subtractCellAndPrune(rects, cellOf(rect));
    }
    freeRects = rects;
    needsRebuild = false;
  };

  // BSSF(余りの短辺最小→面積最小→左上優先)。決定的な結果になるようtie-breakする
  const findBestCell = (cellW, cellH) => {
    let best = null;
    for (const rect of freeRects) {
      if (cellW > rect.w || cellH > rect.h) { continue }
      const shortSide = Math.min(rect.w - cellW, rect.h - cellH);
      const area = rect.w * rect.h;
      if (
        best === null
        || shortSide < best.shortSide
        || (shortSide === best.shortSide && area < best.area)
        || (
          shortSide === best.shortSide && area === best.area
          && (rect.y < best.rect.y
            || (rect.y === best.rect.y && rect.x < best.rect.x)
            || (rect.y === best.rect.y && rect.x === best.rect.x && rect.w < best.rect.w)
            || (rect.y === best.rect.y && rect.x === best.rect.x && rect.w === best.rect.w && rect.h < best.rect.h))
        )
      ) {
        best = { shortSide, area, rect };
      }
    }
    return best;
  };

  const place = (width, height) => {
    if (IsDev.isDev) {
      IsDev.assert(isPositiveInteger(width), "atlas packer: width must be a positive integer");
      IsDev.assert(isPositiveInteger(height), "atlas packer: height must be a positive integer");
    }
    // prod では不正寸法で壊れた矩形を作らないよう null を返す(呼び出し側の保証が前提)
    if (!isPositiveInteger(width) || !isPositiveInteger(height)) { return null }
    const cellW = width + padding * 2;
    const cellH = height + padding * 2;
    if (cellW > pageSize || cellH > pageSize) { return null }
    // 解放した穴を探索前に反映する(失敗時のみ再構築していた旧来形より配置品質が安定する)
    if (needsRebuild) { rebuildFreeRects() }
    const best = findBestCell(cellW, cellH);
    if (!best) { return null }
    const cell = { x: best.rect.x, y: best.rect.y, w: cellW, h: cellH };
    freeRects = subtractCellAndPrune(freeRects, cell);
    // 呼び出し側が書き換えても配置台帳が壊れないよう凍結する
    // (free は identity で照合する為、複製を返してはいけない)
    const rect = Object.freeze({ x: cell.x + padding, y: cell.y + padding, w: width, h: height });
    placements.push(rect);
    liveRects.add(rect);
    return rect;
  };

  // rectはplace()が返したオブジェクトをそのまま渡す(値ではなくidentityで照合する)
  const free = (rect) => {
    if (!liveRects.delete(rect)) { return false }
    placements.splice(placements.indexOf(rect), 1);
    needsRebuild = true;
    return true;
  };

  return Object.freeze({
    pageSize,
    padding,
    place,
    free,
    // このパッカーが発行した配置済み矩形かどうか(identityで照合する)
    has: (rect) => liveRects.has(rect),
    // 配置済み矩形のスナップショット(新しい配列。矩形自体は凍結済みのものを共有する)
    rects: () => [...placements],
    // 全配置を解放してページ全体を空に戻す
    clear: () => {
      freeRects = [{ x: 0, y: 0, w: pageSize, h: pageSize }];
      placements.length = 0;
      liveRects.clear();
      needsRebuild = false;
    },
    get count() { return placements.length },
    // 現在の空きリストの枚数。free()直後は次回place()の再構築まで解放分が反映されない
    get freeRectCount() { return freeRects.length },
  });
};
