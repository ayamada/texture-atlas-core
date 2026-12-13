// texture atlas の backend 非依存コア(@tir.jp/texture-atlas-core の公開入口)。
// WebGPU / WGSL / DOM / navigator に依存しない純 JS だけを export する。

export { createAtlasPacker } from "./atlas-packer.mjs";
export { createAtlasPlacements } from "./atlas-placements.mjs";
export { createTextureRegistry } from "./texture-registry.mjs";
export { getScaledDims } from "./page-scale.mjs";
export { DEFAULT_MAX_SCALE, DEFAULT_PADDING } from "./constants.mjs";
