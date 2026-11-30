// テクスチャページ用の2D矩形パッカー(MaxRects / Best Short Side Fit)。
//
// - ページ全体を1枚の空き矩形から始め、place()のたびに選択した矩形を
//   配置セル(パディング込み)で分割し、他の空き矩形に完全に含まれるものを除去する。
// - 空き矩形同士は重なり得る(MaxRectsの「最大矩形」表現)。配置済みセルとは重ならない。
// - free()は空きリストを即時更新せずdirtyフラグを立てるだけ。次のplace()で収まらない時に
//   配置済みセルから空きリストを再構築する(通常のunregister程度では再構築しない)。
//   再構築は増分経路と同じ分割・含包除去を逐次適用する(別実装を持たない)。
// - 返すrectは「パディングを除いた実画像矩形」。padding=1ならページ端にも1px残る
//   ((0,0)は透明デッドゾーンとして予約される)。呼び出し側の書き換えで内部状態が壊れないよう凍結して返す。
// - 不正な寸法(非整数・0以下)はdev時のみError。prodではnullを返す(nullは空き無しも表す)。
// - 引数の検証は `@tir.jp/is-dev` の assert(dev専用)。prodビルドでは除去される前提で、
//   呼び出し側は正常な size / padding を保証する。
import * as IsDev from "@tir.jp/is-dev";

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

export const createAtlasPacker = (params = {}) => {
  const { size, padding = 1 } = params;
  if (IsDev.isDev) {
    IsDev.assertOnlyValidParams2(params, ["size", "padding"]);
    IsDev.assert(Number.isInteger(size) && size > 0, "atlas packer: size must be a positive integer");
    IsDev.assert(Number.isInteger(padding) && padding >= 0, "atlas packer: padding must be a non-negative integer");
  }

  let freeRects = [{ x: 0, y: 0, w: size, h: size }];
  const placements = [];
  let needsRebuild = false;

  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  const cellOf = (rect) => ({
    x: rect.x - padding,
    y: rect.y - padding,
    w: rect.w + padding * 2,
    h: rect.h + padding * 2,
  });

  // 他の矩形に完全に含まれる矩形を除去する為の述語(自分自身も含む)
  const contains = (outer, inner) => (
    outer.x <= inner.x && outer.y <= inner.y
    && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h
  );

  // rectsからcellの領域を除き、含包除去も行って返す。
  // 既存rect同士の含包関係は操作で変化しない為、新規に生まれた矩形との関係だけを検査すればよい
  const subtractCellAndPrune = (rects, cell) => {
    const kept = [];
    const added = [];
    for (const rect of rects) {
      if (!overlaps(rect, cell)) {
        kept.push(rect);
        continue;
      }
      if (cell.x > rect.x) { added.push({ x: rect.x, y: rect.y, w: cell.x - rect.x, h: rect.h }) }
      if (cell.x + cell.w < rect.x + rect.w) { added.push({ x: cell.x + cell.w, y: rect.y, w: rect.x + rect.w - (cell.x + cell.w), h: rect.h }) }
      if (cell.y > rect.y) { added.push({ x: rect.x, y: rect.y, w: rect.w, h: cell.y - rect.y }) }
      if (cell.y + cell.h < rect.y + rect.h) { added.push({ x: rect.x, y: cell.y + cell.h, w: rect.w, h: rect.y + rect.h - (cell.y + cell.h) }) }
    }
    const removed = new Set();
    for (const rect of added) {
      if (rect.w <= 0 || rect.h <= 0 || removed.has(rect)) { continue }
      let isContained = false;
      for (const other of kept) {
        if (!removed.has(other) && contains(other, rect)) { isContained = true; break }
      }
      if (!isContained) {
        for (const other of added) {
          if (other !== rect && !removed.has(other) && contains(other, rect)) { isContained = true; break }
        }
      }
      if (isContained) { removed.add(rect); continue }
      // rectの方が他の矩形を含むなら、そちらを除去する(新規rectを優先)
      for (const other of kept) {
        if (!removed.has(other) && contains(rect, other)) { removed.add(other) }
      }
      for (const other of added) {
        if (other !== rect && !removed.has(other) && contains(rect, other)) { removed.add(other) }
      }
    }
    const next = [];
    for (const rect of kept) { if (!removed.has(rect)) { next.push(rect) } }
    for (const rect of added) { if (!removed.has(rect) && rect.w > 0 && rect.h > 0) { next.push(rect) } }
    return next;
  };

  // 配置済みセルから空きリストを作り直す(free()の回収。再構築は失敗時のみなので全走査でよい)。
  // 増分経路と同じ分割・含包除去を、ページ全体から逐次適用して積み直す
  const rebuildFreeRects = () => {
    let rects = [{ x: 0, y: 0, w: size, h: size }];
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
        || (shortSide === best.shortSide && area === best.area && (rect.y < best.rect.y || (rect.y === best.rect.y && rect.x < best.rect.x)))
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
    if (cellW > size || cellH > size) { return null }
    let best = findBestCell(cellW, cellH);
    if (!best && needsRebuild) {
      rebuildFreeRects();
      best = findBestCell(cellW, cellH);
    }
    if (!best) { return null }
    const cell = { x: best.rect.x, y: best.rect.y, w: cellW, h: cellH };
    freeRects = subtractCellAndPrune(freeRects, cell);
    // 呼び出し側が書き換えても配置台帳が壊れないよう凍結する
    // (free は identity で照合する為、複製を返してはいけない)
    const rect = Object.freeze({ x: cell.x + padding, y: cell.y + padding, w: width, h: height });
    placements.push(rect);
    return rect;
  };

  // rectはplace()が返したオブジェクトをそのまま渡す(値ではなくidentityで照合する)
  const free = (rect) => {
    const index = placements.indexOf(rect);
    if (index < 0) { return false }
    placements.splice(index, 1);
    needsRebuild = true;
    return true;
  };

  return {
    size,
    padding,
    place,
    free,
    get count() { return placements.length },
  };
};
