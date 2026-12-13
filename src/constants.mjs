// core 共通の既定値(公開 export)。
// パッカー / 台帳 / 縮小寸法で同じ値を参照し、既定値のドリフトを防ぐ。

// 配置セルの上下左右に入る透明デッドゾーンの既定値(px)。
// 0 を明示すればデッドゾーン無しも指定できる。
export const DEFAULT_PADDING = 1;

// 倍々縮小の打ち止め上限の既定値(getScaledDims の maxScale)。
export const DEFAULT_MAX_SCALE = 1 << 20;
