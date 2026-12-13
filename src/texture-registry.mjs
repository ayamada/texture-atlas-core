// テクスチャ登録のレジストリ(textureKey -> entry)
//
// バックエンド側は subscribe によって、変更通知を受け取れる。
// (register/unregister/clear が行われると notify される。)
//
// 失敗の哲学(パッケージ全体で共通):
// - 期待される実行時失敗は sentinel で返す(このモジュールでは該当なし。unregister は false)。
// - 契約違反は Error を投げる(dev専用の assert と、計算結果に依存する常時throwに分類する)。
// - listener の例外はホスト側のバグであり、握り潰さない。ただし同期throwは register の
//   戻り値と残りの購読者への通知を壊す為、通知を隔離した上で非同期に再投出する
//   (uncaught としてホストに届く)。他の購読者と register の戻り値は守る。
//
// NB: entry の形はこのモジュールの契約ではない。core は中身を読まず、登録・解除・列挙だけを行う。
// TODO: entry に破棄フックを設定できる拡張を検討(YAGNI推奨。また「core は entry の中身を読まない」約束を壊す為、慎重な検討が必要)。
//
// NB: 通知は開始時点の購読者一覧のコピー(snapshot)に対して行う。
//     通知中にsubscribeしたリスナーは次回の通知から有効になり、通知中にunsubscribeした
//     リスナーは当該回のsnapshotに含まれていればその回は呼ばれる。
//     同一リスナーの二重subscribeは1回分の通知になり、片方の購読解除で登録自体が消える(Setの性質)。
//     listener へは変更されたtextureKeyを渡す(clear時はnull)。引数を受け取らないリスナー(( ) => ...)もよい。
//
// NB: バックエンドは毎フレームも走査する為、Map互換の読み取りAPIを持つ
//     (has / get / size / keys / values / entries / 反復)。書き込みはregister/unregister/clearのみ。
//     反復とkeys等のイテレータは基になるMapのイテレータであり、反復中の変更の意味論はMapに準拠する。
//

import * as IsDev from "@tir.jp/is-dev";

export const createTextureRegistry = () => {
  const entries = new Map();
  const listeners = new Set();
  let sequence = 0;

  const notify = (textureKey) => {
    // 通知中のsubscribe/unsubscribeに反復が影響されないよう、開始時点のコピーに対して呼ぶ
    for (const listener of Array.from(listeners)) {
      // register の戻り値と残りの購読者への通知を奪わないよう、例外は非同期に再投出する
      try { listener(textureKey) } catch (error) { queueMicrotask(() => { throw error }) }
    }
  };

  return Object.freeze({
    // 同期で一意なtextureKey(t1, t2, ...)を返す。内容の差し替えは不可(unregister → 再register)
    register: (entry) => {
      sequence += 1;
      const key = `t${sequence}`;
      entries.set(key, entry);
      notify(key);
      return key;
    },
    // 冪等(未登録はfalse)
    unregister: (textureKey) => {
      if (!entries.delete(textureKey)) { return false }
      notify(textureKey);
      return true;
    },
    has: (textureKey) => entries.has(textureKey),
    // Map.get に準拠する為、未登録はundefinedを返す(台帳のnullとは異なる)。
    get: (textureKey) => entries.get(textureKey),
    get size() { return entries.size },
    keys: () => entries.keys(),
    values: () => entries.values(),
    entries: () => entries.entries(),
    [Symbol.iterator]: () => entries[Symbol.iterator](),
    // 変更購読。戻り値は購読解除する関数。
    // listenerの型検査はコード由来の値の為、dev専用assertでよい(is-devの方針)。
    subscribe: (listener) => {
      if (IsDev.isDev) {
        IsDev.assert(typeof listener === "function", "texture registry: listener must be a function");
      }
      listeners.add(listener);
      return () => { listeners.delete(listener) };
    },
    // 一括解除。空でなければ購読者へ **1 回だけ** 通知する(per-entry の通知はしない)。
    // NB: sequence は戻さない。戻すと clear 前に開始した非同期 load の textureKey が
    //     再利用され、別テクスチャの完了を現役と誤認する(ABA)。
    // NB: listeners はクリアしない(購読はレジストリの寿命に紐づく)。
    clear: () => {
      if (entries.size === 0) { return }
      entries.clear();
      notify(null);
    },
  });
};
