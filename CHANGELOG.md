# CHANGELOG

## 1.0.1 (2026-12-01)

- 修正: `getScaledDims` が `maxScale` を上限として守らない不具合。
    - 2 のべきでない `maxScale` では、最後の倍が上限を超えていた(例: `maxScale: 3` で `scale: 4`)。
    - 初期の `scale` が `maxScale` より大きい場合、丸めずにそのまま返していた(例: `scale: 8, maxScale: 4` で `scale: 8`)。
    - 最終試行を `maxScale` に丸め、初期値も `maxScale` で丸める。`maxScale` が 2 のべき(既定値 `1 << 20`)の場合は挙動が変わらない。

## 1.0.0 (2026-11-30)

- 初回リリース
