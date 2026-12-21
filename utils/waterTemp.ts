// 水溫的寫法（2026-12-21，《03》§4.1「水溫」）。brews.water_temp 是 numeric(4,1)：最多一位小數。
//
// **整數不補 .0**（92 °C），有小數才顯示一位（92.5 °C）。畫面上顯示水溫的地方一律走這裡：
// 紀錄詳情與分享頁（BrewReadonlySections）、結算頁（summary.ts）、紀錄卡片（brewCard.ts）、
// 豆子詳情的比較表（beanCompare.ts）、和 M/D 那一杯相比（brewDiff.ts）。
// tests/unit/water-temp.test.ts 另外掃這幾個檔案，擋下直接把 water_temp 接上「°」的寫法。
//
// 輸入框的規則（最多三位整數、一位小數，多打的位數打不進去）在 NumberField 的 decimals／maxIntegerDigits。

/** numeric(4,1) 的整數最多三位、小數最多一位 */
export const WATER_TEMP_DECIMALS = 1
export const WATER_TEMP_INTEGER_DIGITS = 3

/**
 * 水溫的數字部分：92 → '92'、92.5 → '92.5'、92.0 → '92'。沒填是 null。
 * numeric 欄位讀回來可能是字串（'92.0'）或帶浮點誤差的數字，一律先四捨五入到一位再轉字串。
 */
export function waterTempText(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  const rounded = Math.round(n * 10) / 10
  // -0 → '0'
  return String(rounded === 0 ? 0 : rounded)
}

/** 有單位的寫法：「92 °C」「92.5 °C」（數字與單位之間一個空格，和「15 g」一樣）。沒填是 null */
export function waterTempLabel(value: number | string | null | undefined): string | null {
  const text = waterTempText(value)
  return text === null ? null : `${text} °C`
}
