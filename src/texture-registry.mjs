// テクスチャ登録のレジストリ(textureKey -> entry)
//
// バックエンド側は subscribe によって、変更通知を受け取れる。
// (register/unregister/clear が行われると notify される。)
//
// NB: entry の形はこのモジュールの契約ではない。core は中身を読まず、登録・解除・列挙だけを行う。
// TODO: entry に破棄フックを設定できる拡張を検討(YAGNI推奨。また「core は entry の中身を読まない」約束を壊す為、慎重な検討が必要)。
//
// NB: listener の例外は他の購読者と register の戻り値を壊さないよう、非同期に再投出する。
// NB: バックエンドは毎フレームも走査する為、Map互換の読み取りAPIを持つ
//     (has / get / size / 反復)。書き込みはregister/unregister/clearのみ。
//

export const createTextureRegistry = () => {
  const entries = new Map();
  const listeners = new Set();
  let sequence = 0;

  const notify = () => {
    for (const listener of listeners) {
      // register の戻り値と残りの購読者への通知を奪わないよう、例外は非同期に再投出する
      try { listener() } catch (error) { queueMicrotask(() => { throw error }) }
    }
  };

  return {
    // 同期で一意なtextureKey(t1, t2, ...)を返す。内容の差し替えは不可(unregister → 再register)
    register: (entry) => {
      sequence += 1;
      const key = `t${sequence}`;
      entries.set(key, entry);
      notify();
      return key;
    },
    // 冪等(未登録はfalse)
    unregister: (textureKey) => {
      if (!entries.delete(textureKey)) { return false }
      notify();
      return true;
    },
    has: (textureKey) => entries.has(textureKey),
    get: (textureKey) => entries.get(textureKey),
    get size() { return entries.size },
    [Symbol.iterator]: () => entries[Symbol.iterator](),
    // 変更購読。戻り値は購読解除する関数
    subscribe: (listener) => {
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
      notify();
    },
  };
};
