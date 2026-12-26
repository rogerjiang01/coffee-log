// 沖煮表單的型別。放在 utils 讓 Nuxt 自動匯入。

/** 四個維度皆為 1–5 的整數，皆可省略（§3.5） */
export interface Intensity {
  acidity?: number
  sweetness?: number
  body?: number
  bitterness?: number
}

/** 強度的四個維度：名稱與順序。表單（IntensityPicker）與唯讀的顯示（IntensityDisplay）共用 */
export const INTENSITY_DIMENSIONS: { key: keyof Intensity, label: string }[] = [
  { key: 'acidity', label: '酸質' },
  { key: 'sweetness', label: '甜感' },
  { key: 'body', label: '醇厚' },
  { key: 'bitterness', label: '苦味' },
]

export interface BrewFormValues {
  bean_id: string | null
  brew_method_id: string | null
  dose: number | null
  water_temp: number | null
  /** 使用水（brews.water_type，2026-12-21）：自由輸入。表單裡是字串，存的時候前後空白去掉、空字串存成 null（waterTypeForSave） */
  water_type: string
  grinder_id: string | null
  grind_setting: number | null
  dripper_id: string | null
  kettle_id: string | null
  filter_id: string | null
  server_id: string | null
  total_time: number | null
  /**
   * 這一杯的時間是不是用碼錶填入的（brews.stopwatch_used，2026-12-14）。碼錶的「填入紀錄」設成 true，
   * 新增時寫進資料庫；再沖一次不沿用。編輯頁沒有碼錶，也不寫這一欄（存的值保持原樣），
   * 但會讀進來：換手法、改粉重時碼錶量的時間要留著（2026-12-26，stepsAfterTemplate）
   */
  stopwatch_used: boolean
  brewed_at: string
  rating: number | null
  is_favorite: boolean
  tasting_notes: string
  intensity: Intensity
}

/**
 * 使用水最多幾個字（2026-12-21）。只是輸入框的 maxlength，資料庫沒有限制、也不另外報錯。
 * 40 字放得下「品牌＋產品名＋混合比例」（例如「Kirkland 好市多礦泉水＋第三波咖啡水 1:1」約 30 字），
 * 再長就不是一個名稱了；320 寬的紀錄詳情、結算頁上換行也還在三行以內
 */
export const WATER_TYPE_MAX_LENGTH = 40

/** 使用水存進資料庫的值：前後空白去掉，空字串是 null */
export function waterTypeForSave(value: string | null | undefined): string | null {
  return value?.trim() || null
}

/** datetime-local 需要本地時間字串；資料庫存 UTC，轉換在前端完成（§0.7） */
export function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
