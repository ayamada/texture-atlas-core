# CHANGELOG

## 2.0.0 (2026-12-13)

破壊的変更を含む版です。

- 破壊的変更: `createAtlasPacker` / `createAtlasPlacements` のページサイズ引数を `size` から `pageSize` に改名し、プロパティも `pageSize` に統一しました(`getScaledDims` の `pageSize` と語彙を揃えました)。
- 破壊的変更: `createAtlasPlacements` の失敗時の返り値を `undefined` から `null` に統一しました(`place` / `rect` / `uvRect`)。
- 破壊的変更: `adoptPacker` の前提違反(空でない台帳・`pageSize` / `padding` 不一致・不正なパッカー)は dev 専用の検証から常時 `Error` に変更しました。
- 破壊的変更: `adoptRect` は登録の成否を boolean で返すようになりました(既存キーは `false`)。他パッカーの矩形・ページ外の矩形・不正な形状は常時 `Error` です。登録はアップロード前に行う形式(R2)が正式な契約になりました。
- 破壊的変更: `getScaledDims` の引数検証を常時 `Error` に変更しました(prod で不正な縮小率を渡してもループが止まらなくなる事はなくなりました)。
- 破壊的変更: `getScaledDims` の返り値に `fits` を追加し、凍結されるようになりました。
- 破壊的変更: レジストリの通知は購読者一覧のスナップショットに対して行われ、listener へ変更された `textureKey`(`clear` 時は `null`)が渡されるようになりました。
- 追加: 定数 `DEFAULT_PADDING` / `DEFAULT_MAX_SCALE` を公開し、内部の既定値もそこから取るようにしました。
- 追加: パッカーに `has(rect)` / `rects()` / `clear()` / `freeRectCount` を、台帳に `keys()` / 反復 / `clear()` を、レジストリに `keys()` / `values()` / `entries()` を追加しました。
- 改善: `free()` した穴は次の `place()` の探索前に反映されるようになりました(以前は失敗した時だけ再構築していました)。
- 改善: API オブジェクト(`createAtlasPacker` / `createAtlasPlacements` / `createTextureRegistry` の返り値)は凍結されるようになりました。
- 内部整理: 矩形演算を `src/rect-ops.mjs` へ切り出し、定数を `src/constants.mjs` へ集約しました(公開 export は不変)。

## 1.0.1 (2026-12-01)

- 修正: `getScaledDims` が `maxScale` を上限として守らない不具合。
    - 2 のべきでない `maxScale` では、最後の倍が上限を超えていた(例: `maxScale: 3` で `scale: 4`)。
    - 初期の `scale` が `maxScale` より大きい場合、丸めずにそのまま返していた(例: `scale: 8, maxScale: 4` で `scale: 8`)。
    - 最終試行を `maxScale` に丸め、初期値も `maxScale` で丸める。`maxScale` が 2 のべき(既定値 `1 << 20`)の場合は挙動が変わらない。

## 1.0.0 (2026-11-30)

- 初回リリース
