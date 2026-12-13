// 矩形の基本演算(パッカー内部モジュール。公開 export にはしない)。
// cell を rects から差し引いて最大矩形リストを返す分割・含包除去だけを持つ。

// 他の矩形に完全に含まれる矩形を除去する為の述語(自分自身も含む)
export const containsRect = (outer, inner) => (
  outer.x <= inner.x && outer.y <= inner.y
  && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h
);

export const rectsOverlap = (a, b) => (
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
);

// rectsからcellの領域を除き、含包除去も行って返す。
// 既存rect同士の含包関係は操作で変化しない為、新規に生まれた矩形との関係だけを検査すればよい
export const subtractCellAndPrune = (rects, cell) => {
  const kept = [];
  const added = [];
  for (const rect of rects) {
    if (!rectsOverlap(rect, cell)) {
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
      if (!removed.has(other) && containsRect(other, rect)) { isContained = true; break }
    }
    if (!isContained) {
      for (const other of added) {
        if (other !== rect && !removed.has(other) && containsRect(other, rect)) { isContained = true; break }
      }
    }
    if (isContained) { removed.add(rect); continue }
    // rectの方が他の矩形を含むなら、そちらを除去する(新規rectを優先)
    for (const other of kept) {
      if (!removed.has(other) && containsRect(rect, other)) { removed.add(other) }
    }
    for (const other of added) {
      if (other !== rect && !removed.has(other) && containsRect(rect, other)) { removed.add(other) }
    }
  }
  const next = [];
  for (const rect of kept) { if (!removed.has(rect)) { next.push(rect) } }
  for (const rect of added) { if (!removed.has(rect) && rect.w > 0 && rect.h > 0) { next.push(rect) } }
  return next;
};
