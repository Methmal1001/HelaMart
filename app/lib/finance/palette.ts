/**
 * Finance chart palette — validated with the dataviz validator (light surface #ffffff):
 * lightness band, chroma floor, CVD separation (worst ΔE 10.9) and normal-vision floor pass.
 * Slot 3 (amber) is below 3:1 contrast, so every chart ships a legend and a table view.
 * Hues are assigned in this fixed order and follow the entity, never its rank.
 */
export const SERIES = ['#2B5CB8', '#0E9384', '#D08A1E', '#8A63C9', '#C2507A'] as const
export const OTHER = '#94A3B8'
export const seriesColor = (i: number) => (i < SERIES.length ? SERIES[i]! : OTHER)
