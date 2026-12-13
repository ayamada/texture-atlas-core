# @tir.jp/texture-atlas-core

WebGPU / WGSL / DOM / navigator に依存しない、texture atlas の純 JS コアです。
MaxRects パッカー・textureKey レジストリ・配置台帳・縮小寸法の計算を提供し、
WebGPU backend と WebGL2 backend の両方から共有できます。

- テクスチャソースの寸法読み取り(canvas / ImageBitmap 等の DOM オブジェクトを読む処理)は含みません。
- ページサイズ・format の既定値や制約値は含みません(format 名が WebGPU の語彙であり、backend 非依存ではない為)。
    - ただし配置の振る舞いに効く既定値(`DEFAULT_PADDING` / `DEFAULT_MAX_SCALE`)は core の語彙として公開します。

## 公開 API

```js
import {
    createAtlasPacker,
    createAtlasPlacements,
    createTextureRegistry,
    getScaledDims,
    DEFAULT_PADDING,
    DEFAULT_MAX_SCALE,
} from "@tir.jp/texture-atlas-core";
```

- `DEFAULT_PADDING = 1` は配置セルの上下左右に入る透明デッドゾーンの既定値です。
- `DEFAULT_MAX_SCALE = 1 << 20` は `getScaledDims` の倍々縮小の打ち止め上限の既定値です。

## 失敗と検証の哲学

失敗の扱いはパッケージ全体で次の規則に統一しています。

- **期待される実行時失敗は sentinel で返します**(throw しません)。置けない配置は `null`、解放対象が無い場合は `false`、収まらない寸法は `fits: false` です。
- **契約違反は `Error` です。** 検証は次の 2 種類に分類します。
    - コード由来の値(textureKey が string、listener が関数、未知パラメータの綴り等)は dev でのみ検査します(`@tir.jp/is-dev` の `assert`)。dev で通れば prod でも同じ値である為、prod ビルドでは除去されます。
    - 計算結果に依存する値(`getScaledDims` の寸法・縮小率、再パック計画の一致・矩形の所有や境界、生成時のページ設定等)は dev テストに現れず prod 実データでのみ壊れうる為、**常時 `Error` を投げます**(assert にしません)。
- **listener の例外は握り潰しません。** 同期 throw は `register` の戻り値と他の購読者への通知を壊す為、通知は隔離した上で例外を非同期に再投出します(uncaught exception としてホストに届きます)。

## createAtlasPacker({ pageSize, padding = DEFAULT_PADDING })

MaxRects / Best Short Side Fit の矩形パッカーです。`pageSize` はページの 1 辺(px)で正方形を前提とします。

- `pageSize` / `padding` の不正値と `pageSize <= padding * 2` は**常時 `Error`** です。
- `place(width, height)` は凍結済みの `{ x, y, w, h }` または `null` を返します。失敗した時は配置状態を変えません。
    - `width` / `height` は 1 以上の整数です。不正な寸法は dev 時のみ `Error` で、prod では `null` を返します(prod の `null` は「空き無し」も表します)。
    - `free()` した穴は次の `place()` の探索前に空きリストへ反映されます。
- `free(rect)` は `place()` が返したオブジェクトを identity で照合します。冪等で、未配置の矩形は `false` を返します。
- `has(rect)` はその矩形をこのパッカーが発行したかどうかを identity で返します。
- `rects()` は配置済み矩形の一覧のスナップショットを返します。`count` は配置済みの枚数、`freeRectCount` は現在の空きリストの枚数です(ただし `free()` 直後は次回 `place()` の再構築まで解放分が反映されません)。
- `clear()` は全配置を解放してページ全体を空に戻します。
- `padding = 1` のとき、ページの `(0,0)` は透明デッドゾーンとして予約されます。セルは実画像の周囲に `padding` を持ちます。
- パッカーのオブジェクト自体も凍結されます。その為 `pageSize` 等を後から書き換えて内部状態とずらす事故は起きません。

## createAtlasPlacements({ pageSize, padding = DEFAULT_PADDING })

ページ内の配置台帳(textureKey -> ピクセル矩形)です。`textureKey` は string です。
台帳の `pageSize` / `padding` は生成時の値であり、採用するパッカーのプロパティを動的には参照しません。

- 配置(登録)は**アップロードに先行します**。アップロード先の座標とサイズを確定させるのがこの台帳の役割である為、「アップロード成功後に登録する」事はできません。台帳の entry は「予約済み領域」を意味し、アップロード完了を意味しません。アップロードに失敗した entry は、そのページを描画に使えるようにする前に `free()` で返却する事が呼び出し側の責務です。
- `place(textureKey, width, height)` は矩形または `null` を返します。失敗時(収まらない・同じ `textureKey` が登録済み)は台帳を変えません。
- `free(textureKey)` は冪等です。`releaseMissing(hasTexture)` は登録の無くなった領域をまとめて解放し、解放した数を返します。
- `rect(textureKey)` は内部の凍結矩形をそのまま返します(未配置は `null`)。`uvRect(textureKey)` は左上原点の正規化 `[u0, v0, u1, v1]` を返します(未配置は `null`)。y 反転はアップロード側の責務です。
- `keys()` は登録済みキーのスナップショットを返し、台帳自体も `[textureKey, rect]` を反復できます(反復開始時点のスナップショットに対して行います)。`clear()` は台帳と採用中パッカーの配置を全て解放します。
- `adoptPacker(packer)` は別パッカーで計画した再パック結果を採用します。**空の台帳**に限る事・`pageSize` / `padding` が一致する事・パッカーの形(`place` / `free` / `has`)は**常時 `Error`** で検証します(計画とページの不一致は世代依存であり、prod 実データで初めて起きうる為)。
- `adoptRect(textureKey, rect)` は計画済みの矩形を登録し、成否を boolean で返します(登録はアップロード前に行って構いません)。既に登録済みのキーには `false` を返し、二重確保しません。矩形が採用中のパッカーのものである事・有限の矩形である事・ページ内である事は**常時 `Error`** で検証します。重なりの検査は計画側(パッカー)の責務です。
- `has(textureKey)` / `count` / `pageSize` / `padding` を持ちます。

## createTextureRegistry()

`textureKey -> entry` のレジストリです。entry は不透明な値で、core は中身を読みません(解釈は利用側の backend の契約です)。

- `register(entry)` は同期で一意な `t1`, `t2`, ... を返します。内容の差し替えはできません(unregister して再登録します)。
- `unregister(textureKey)` は冪等です(未登録は `false`)。
- `has` / `get` / `size` / `keys` / `values` / `entries` / `[Symbol.iterator]`(`[textureKey, entry]`)を持ちます。`get` は Map に準拠し、未登録は `undefined` を返します。
- `subscribe(listener)` は変更購読で、戻り値は購読解除関数です。`register` / `unregister` / `clear` で通知し、listener へは変更された `textureKey` を渡します(`clear` 時は `null`)。引数を受け取らない listener も使えます。
    - 通知は開始時点の購読者一覧のコピーに対して行います。通知中の subscribe は次回から有効になり、通知中の unsubscribe は当該回の通知を止めません。
    - 同一 listener の二重 subscribe は 1 回分の通知になり、片方の購読解除で登録自体が消えます。
    - listener が throw しても `register` の戻り値と他の listener への通知は失われず、例外は `queueMicrotask` で非同期に再投出されます(uncaught exception としてホストに届きます)。
- `clear()` は一括解除で、空でなければ購読者へ 1 回だけ通知します。通知は 1 回で、`textureKey` の連番は戻しません(clear 前に開始した非同期処理との ABA を防ぐ為)。

## getScaledDims({ width, height, scale = 1, pageSize, padding = DEFAULT_PADDING, maxScale = DEFAULT_MAX_SCALE })

アップロード寸法を決めます。戻り値は凍結済みの `{ scale, scaledW, scaledH, fits }` です。

- ページに収まらないソースは、そのテクスチャだけ倍々に縮小します。寸法は 1px 未満になりません。
- `fits` は返した寸法がページに収まるかどうかです。`scale === maxScale` でも収まらない場合は `fits: false` でその寸法を返します。
- `pageSize` は呼び出し側のページ仕様です(core は既定値を持ちません)。
- `padding` は配置セルの上下左右に入る寸法で、既定値は `DEFAULT_PADDING` です。デッドゾーンを使わない場合は `padding: 0` を明示します。
- 不正な引数(有限でない・0 以下・`pageSize <= padding * 2` 等)は**常時 `Error`** です(寸法や縮小率はホスト側の計算結果でありうる為、prod でも検証します)。
- `maxScale` は倍々縮小の打ち止めで、戻り値の `scale` は `maxScale` を超えません。
    - 初期の `scale` が `maxScale` より大きい場合は `maxScale` に丸めます。
    - 最後の試行も `maxScale`(2 のべきでない場合はその値)で行います。`maxScale` まで縮小しても収まらない場合は `scale: maxScale` の寸法を返します。

## 失敗時の挙動

- パッカー / 台帳の `place` は、失敗しても配置状態を変えません(パッカーも台帳も `null`)。同じ `textureKey` への二重 `place` / `adoptRect` は領域を二重確保しません(前者は `null`、後者は `false`)。
- `free` / `unregister` は冪等です。`clear` は空の時は通知しません。
- レジストリの listener の例外は他の購読者へ伝播させず、非同期に再投出します。
- 引数の検証は、分類に応じて dev 時だけ行うものと常時行うものがあります(「失敗と検証の哲学」を参照)。

## dev と prod

引数の検証には `@tir.jp/is-dev` の `assert` / `assertOnlyValidParams2` を使っています。`IS_DEV=true` の時だけ検証が有効で、prod ビルド(`IS_DEV=false`)では検証ごと除去されます。`IS_DEV` を定義しない場合、`@tir.jp/is-dev` は dev として扱います。抑止するには bundler の `define` で `IS_DEV=false` を指定します。

```js
createAtlasPacker({ pageSize: 64, pageSiz: 64 }); // dev: Error(found invalid parameters)
createAtlasPacker({ pageSize: 64 }).place(0, 4); // dev: Error(width must be a positive integer) / prod: null
getScaledDims({ width: 10, height: 10, scale: 0, pageSize: 16 }); // 常時: Error(scale must be a positive number)
getScaledDims({ width: 10, height: 10, pageSize: 2, padding: 1 }); // 常時: Error(pageSize must be greater than padding * 2)
```

prod では dev 専用の検証が無い為、**呼び出し側がコード由来の正常な値・キーを保証**してください。一方、計算結果由来の値の検証(生成時のページ設定、`getScaledDims` の引数、再パック採用時の前提)は常時実行されます。正しさに必要なガード(例: 不正寸法で壊れた矩形を作らない)は assert の外側に残しています。

## 非目標

- ページ形状は正方形のみです。長方形ページは表現しません。
- 矩形の回転配置はしません(テクスチャの向きは呼び出し側の契約です)。
- 配置の整列(alignment)指定は持ちません。
- 配置ヒューリスティックは Best Short Side Fit に固定します。
- 型定義(`.d.ts`)は提供しません(現時点では API がまだ安定していない為)。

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
