// 數值輸入框（NumberField）打字當下的清理與解析。抽出來是為了能單獨測（tests/unit/number-input.test.ts）。
//
// 三種模式：
//   integer             只留數字與負號（刻度以外的整數欄位，例如分段的累積水量）
//   一般                 留數字、小數點、負號（粉重）
//   decimals／maxIntegerDigits  有位數上限（水溫，2026-12-21：numeric(4,1)）
//
// **有位數上限時，多打的位數打不進去**（不是四捨五入）：
// 輸入框裡看到的就是會存進去的值。四捨五入的話，框裡是「92.55」、存的是 92.6，
// 使用者看不出來被改了；擋掉的話，第三位小數按下去沒有反應，一看就知道只能到一位。
// 貼上「92.55」也一樣只留「92.5」（截斷，不進位），和一個字一個字打的結果相同。

export interface NumberInputRule {
  integer?: boolean
  /** 小數最多幾位 */
  decimals?: number
  /** 整數部分最多幾位 */
  maxIntegerDigits?: number
}

/** 打字當下的字串：去掉不合法的字元，有位數上限時把超過的位數拿掉 */
export function cleanNumberInput(raw: string, rule: NumberInputRule = {}): string {
  if (rule.integer) return raw.replace(/[^\d-]/g, '')
  const loose = raw.replace(/[^\d.-]/g, '')
  if (rule.decimals === undefined && rule.maxIntegerDigits === undefined) return loose

  // 負號只留最前面那一個；小數點只留第一個
  const negative = loose.startsWith('-')
  const unsigned = loose.replace(/-/g, '')
  const dot = unsigned.indexOf('.')
  let whole = dot === -1 ? unsigned : unsigned.slice(0, dot)
  let fraction = dot === -1 ? null : unsigned.slice(dot + 1).replace(/\./g, '')
  if (rule.maxIntegerDigits !== undefined) whole = whole.slice(0, rule.maxIntegerDigits)
  if (fraction !== null && rule.decimals !== undefined) {
    // 0 位小數：連小數點都不留
    fraction = rule.decimals === 0 ? null : fraction.slice(0, rule.decimals)
  }
  return `${negative ? '-' : ''}${whole}${fraction === null ? '' : `.${fraction}`}`
}

/** 清理過的字串 → 值。還沒打完的（空的、只有「-」「.」「-.」）是 null；「92.」是 92 */
export function parseNumberInput(cleaned: string): number | null {
  if (cleaned === '' || cleaned === '-' || cleaned === '.' || cleaned === '-.') return null
  const parsed = Number(cleaned)
  return Number.isNaN(parsed) ? null : parsed
}
