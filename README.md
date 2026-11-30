# @tir.jp/texture-atlas-core

WebGPU / WGSL / DOM / navigator に依存しない、texture atlas の純 JS コアです。
MaxRects パッカー・textureKey レジストリ・配置台帳・縮小寸法の計算を提供し、
WebGPU backend と WebGL2 backend の両方から共有できます。

- テクスチャソースの寸法読み取り(canvas / ImageBitmap 等の DOM オブジェクトを読む処理)は含みません。
- ページサイズ・format の既定値や制約値は含みません(format 名が WebGPU の語彙であり、backend 非依存ではない為)。

## 公開 API

```js
import {
    createAtlasPacker,
    createAtlasPlacements,
    createTextureRegistry,
    getScaledDims,
} from "@tir.jp/texture-atlas-core";
```

### createAtlasPacker({ size, padding = 1 })

MaxRects / Best Short Side Fit の矩形パッカーです。`size` はページの 1 辺(px)です。

- `place(width, height)` は凍結済みの `{ x, y, w, h }` または `null` を返します。失敗した時は内部状態を変えません。
    - `width` / `height` は 1 以上の整数です。戻り値を書き換えても内部状態は変わりません。
    - 不正な寸法(非整数・0 以下)は **dev 時のみ** `Error` です。prod では `null` を返します(prod の `null` は「空き無し」も表します)。
- `free(rect)` は `place()` が返したオブジェクトを identity で照合します。冪等で、未配置の矩形は `false` を返します。
- `count` は配置済みの枚数です。
- `padding = 1` のとき、ページの `(0,0)` は透明デッドゾーンとして予約されます。セルは実画像の周囲に `padding` を持ちます。
- `free()` は空きリストを即時更新せず、次の `place()` が失敗した時に配置済みセルから再構築します。

### createAtlasPlacements({ size, padding = 1 })

ページ内の配置台帳(textureKey -> ピクセル矩形)です。`size` / `padding` はパッカーのページ仕様です。

- `place(textureKey, width, height)` は矩形または `undefined` を返します。失敗時(収まらない・同じ `textureKey` が登録済み)は台帳を変えません。
- `free(textureKey)` は冪等です。`releaseMissing(hasTexture)` は登録の無くなった領域をまとめて解放し、解放した数を返します。
- `rect(textureKey)` は凍結済みの複製、`uvRect(textureKey)` は左上原点の正規化 `[u0, v0, u1, v1]` を返します(未配置は `undefined`)。y 反転はアップロード側の責務です。
- `adoptPacker(packer)` は別パッカーで計画した再パック結果を採用します。**空の台帳**に限り、`size` / `padding` が現在のページ仕様と一致する場合だけ使えます(dev では不一致を `Error` にします)。採用後、台帳の `size` / `padding` はパッカーの値になります。
- `adoptRect(textureKey, rect)` は計画済みの矩形を登録します。重なりの検査は計画側の責務です。
- `has(textureKey)` / `count` / `size` / `padding` を持ちます。

### createTextureRegistry()

`textureKey -> entry` のレジストリです。entry は不透明な値で、core は中身を読みません(解釈は利用側の backend の契約です)。

- `register(entry)` は同期で一意な `t1`, `t2`, ... を返します。内容の差し替えはできません(unregister して再登録します)。
- `unregister(textureKey)` は冪等です(未登録は `false`)。
- `has` / `get` / `size` / `[Symbol.iterator]`(`[textureKey, entry]`)を持ちます。
- `subscribe(listener)` は変更購読で、戻り値は購読解除関数です。`register` / `unregister` / `clear` で通知します。
    - listener が throw しても `register` の戻り値と他の listener への通知は失われず、例外は `queueMicrotask` で非同期に再投出されます。
- `clear()` は一括解除で、空でなければ購読者へ 1 回だけ通知します。通知は 1 回で、`textureKey` の連番は戻しません(clear 前に開始した非同期処理との ABA を防ぐ為)。

### getScaledDims({ width, height, scale = 1, pageSize, padding = 1, maxScale = 1 << 20 })

アップロード寸法を決めます。戻り値は `{ scale, scaledW, scaledH }` です。

- ページに収まらないソースは、そのテクスチャだけ倍々に縮小します。寸法は 1px 未満になりません。
- `pageSize` は呼び出し側のページ仕様です(core は既定値を持ちません)。
- `padding` は配置セルの上下左右に入る寸法で、既定値は 1(`createAtlasPacker` / `createAtlasPlacements` と同じ透明デッドゾーン)です。デッドゾーンを使わない場合は `padding: 0` を明示します。
- `pageSize > padding * 2` を満たさない設定(1px も入らない)は **dev 時のみ** `Error` です。
- `maxScale` は倍々縮小の打ち止めで、戻り値の `scale` は `maxScale` を超えません。
    - 初期の `scale` が `maxScale` より大きい場合は `maxScale` に丸めます。
    - 最後の試行も `maxScale`(2 のべきでない場合はその値)で行います。`maxScale` まで縮小しても収まらない場合は `scale: maxScale` の寸法を返します。

## 失敗時の挙動

- パッカー / 台帳の `place` は、失敗しても内部状態を変えません(パッカーは `null`、台帳は `undefined`)。
- 同じ `textureKey` への二重 `place` は失敗として扱い、領域を二重確保しません。
- `free` / `unregister` は冪等です。`clear` は空の時は通知しません。
- レジストリの listener の例外は他の購読者へ伝播させず、非同期に再投出します。
- 引数の検証(不正値・未知のパラメータ)は dev 時だけ行い、`Error` を投げます。

## dev と prod

引数の検証には `@tir.jp/is-dev` の `assert` / `assertOnlyValidParams2` を使っています。`IS_DEV=true` の時だけ検証が有効で、prod ビルド(`IS_DEV=false`)では検証ごと除去されます。`IS_DEV` / `IS_PROD` のどちらも定義しない場合、`@tir.jp/is-dev` は dev として扱います。抑止するには bundler の `define` で `IS_DEV=false` / `IS_PROD=true` を指定します。

```js
createAtlasPacker({ size: 64, sise: 64 }); // dev: Error(found invalid parameters)
createAtlasPacker({ size: 64 }).place(0, 4); // dev: Error(width must be a positive integer)
getScaledDims({ width: 10, height: 10, scale: 0 }); // dev: Error(scale must be a positive number)
getScaledDims({ width: 10, height: 10, pageSize: 2, padding: 1 }); // dev: Error(pageSize must be greater than padding * 2)
```

prod では検証が無い為、**呼び出し側が正常な値・キーを保証**してください。正しさに必要なガード(例: 不正寸法で壊れた矩形を作らない)は assert の外側に残しています。

## 純度の契約

- `src/` は相対 import と `@tir.jp/is-dev` だけで完結し、他の外部パッケージを import しません。
- WGSL 生成・`Instance` 32 float ABI・engine options・ブラウザ API・WebGPU の語彙(ページ format 名等)は含みません。
- factory 関数と定数だけを公開します。モジュールを跨ぐ identity 判定(WeakSet / instanceof)には依存しません。配置台帳は textureKey で解放する為、パッカーの `free(rect)` の identity 照合は台帳の内部に閉じます。

## 開発

```text
npm install
npm test
```

- `node --test`(unit)と `oxlint`(lint)を順に実行します。ブラウザ・GPU は不要です。
- lint だけなら `npm run lint` です。

## ライセンス

Zlib です。`LICENSE` を参照してください。
