// 拍豆袋辨識（V2，2026-12-10）：辨識結果 → 豆子表單。前端的純函式（BeanForm 用；tests/unit/bean-photo-fill.test.ts）。
//
// 規則（Roger 2026-12-10，《02》§9.1、《03》§4.26）：
//   - **結果只填空白的欄位**。已經有值的欄位不動，不論是原本就有的、還是辨識進行中使用者自己打的
//   - 處理法、品種對不上現有選項時（id 是 null）：畫面上直接顯示名稱，**按儲存時才建立成自訂選項**
//   - 有兩個以上的烘焙日期時先填第一個，其餘的留給烘焙日期的選單
//   - 累計 4 張照片之後不再顯示辨識按鈕；沒有空白欄位時「拍攝照片以填寫空白欄位」不顯示

import type { BeanFormValues } from './bean.ts'
import { BEAN_PHOTO_ERRORS, BEAN_PHOTO_ACTION_LABELS, type BeanPhotoAction, type BeanPhotoErrorReason } from './beanPhotoMessages.ts'

/** 表單上由上而下的順序：結果浮現時照這個順序錯開 */
export const BEAN_READ_FIELDS = [
  'name', 'roaster', 'roast_date', 'roast_level', 'country_id', 'region', 'processing', 'variety', 'official_notes',
] as const
export type BeanReadField = typeof BEAN_READ_FIELDS[number]

/** 一個表單累計最多送幾張照片去辨識。第 4 張之後不再顯示按鈕（伺服器一次最多 4 張是另一道防護） */
export const MAX_READ_PHOTOS = 4

/** 超過這麼久還沒結果，出現「辨識時間稍長，是否取消辨識？」 */
export const READ_SLOW_MS = 10_000

/**
 * 結果浮現的時間（Roger 2026-12-10 給的預設值，可以微調）：
 *   每一欄掃過 400ms、由上而下每一欄錯開 120ms、柔光在掃完之後 800ms 淡出
 */
export const REVEAL_MS = 400
export const REVEAL_STAGGER_MS = 120
export const GLOW_FADE_MS = 800

/** 處理法、品種：對不上現有選項、要在儲存時新增的名稱 */
export interface PendingLookups {
  processing: string | null
  variety: string | null
}

/** 伺服器回的欄位（server/utils/beanPhotoRead.ts 的 ReadFields） */
export interface BeanReadFields {
  name: string | null
  roaster: string | null
  roast_date: string | null
  roast_date_options: string[]
  roast_level: BeanFormValues['roast_level']
  country_id: string | null
  region: string | null
  processing_method: { id: string | null, name: string } | null
  variety: { id: string | null, name: string } | null
  official_notes: string | null
}

const blankText = (v: string | null | undefined) => !v || !v.trim()

export function isBeanFieldBlank(field: BeanReadField, values: BeanFormValues, pending: PendingLookups): boolean {
  switch (field) {
    case 'name': return blankText(values.name)
    case 'roaster': return blankText(values.roaster)
    case 'roast_date': return blankText(values.roast_date)
    case 'roast_level': return values.roast_level === null
    case 'country_id': return values.country_id === null
    case 'region': return blankText(values.region)
    case 'processing': return values.processing_method_id === null && !pending.processing
    case 'variety': return values.variety_id === null && !pending.variety
    case 'official_notes': return blankText(values.official_notes)
  }
}

export function beanBlankFields(values: BeanFormValues, pending: PendingLookups): BeanReadField[] {
  return BEAN_READ_FIELDS.filter(f => isBeanFieldBlank(f, values, pending))
}

/**
 * 把結果填進**現在還是空白**的欄位（直接改 values 與 pending）。回傳實際填了的欄位，照表單由上而下的順序。
 * 「現在」是結果回來的那一刻：辨識進行中使用者自己填了的欄位，這時已經不是空白，所以不覆蓋。
 */
export function applyReadFields(values: BeanFormValues, pending: PendingLookups, fields: BeanReadFields): BeanReadField[] {
  const filled: BeanReadField[] = []
  const fill = (field: BeanReadField, has: boolean, write: () => void) => {
    if (!has || !isBeanFieldBlank(field, values, pending)) return
    write()
    filled.push(field)
  }
  const text = (v: string | null) => !blankText(v)
  fill('name', text(fields.name), () => { values.name = fields.name!.trim() })
  fill('roaster', text(fields.roaster), () => { values.roaster = fields.roaster!.trim() })
  fill('roast_date', !!fields.roast_date, () => { values.roast_date = fields.roast_date! })
  fill('roast_level', fields.roast_level !== null, () => { values.roast_level = fields.roast_level })
  fill('country_id', fields.country_id !== null, () => { values.country_id = fields.country_id })
  fill('region', text(fields.region), () => { values.region = fields.region!.trim() })
  fill('processing', !!fields.processing_method, () => {
    const pick = fields.processing_method!
    if (pick.id) values.processing_method_id = pick.id
    else pending.processing = pick.name
  })
  fill('variety', !!fields.variety, () => {
    const pick = fields.variety!
    if (pick.id) values.variety_id = pick.id
    else pending.variety = pick.name
  })
  fill('official_notes', text(fields.official_notes), () => { values.official_notes = fields.official_notes!.trim() })
  return filled.sort((a, b) => BEAN_READ_FIELDS.indexOf(a) - BEAN_READ_FIELDS.indexOf(b))
}

/**
 * 烘焙日期的選單（原生 select）：辨識讀到兩個以上的日期時才有。
 * 列出讀到的日期；目前的值不在裡面（使用者自己選了別天）時也列出來，選單才顯示得出目前的值。
 * 最後一項「選擇其他日期…」由畫面加上
 */
export function roastDateChoices(options: string[], current: string): string[] {
  if (options.length < 2) return []
  return current && !options.includes(current) ? [...options, current] : [...options]
}

// ── 錯誤 ─────────────────────────────────────────────

export interface BeanReadFailure {
  reason: BeanPhotoErrorReason
  message: string
  action: BeanPhotoAction | null
  /** 按鈕上的字（「重試」「重新拍攝」），沒有按鈕是 null */
  actionLabel: string | null
}

export function beanReadFailure(reason: BeanPhotoErrorReason): BeanReadFailure {
  const { message, action } = BEAN_PHOTO_ERRORS[reason]
  return { reason, message, action, actionLabel: action ? BEAN_PHOTO_ACTION_LABELS[action] : null }
}

/** 伺服器回的錯誤：認得的 reason 用前後端共用的訊息；認不得的（Vercel 的 413、HTML 錯誤頁）當成服務暫時無法使用 */
export function beanReadFailureFromResponse(status: number, body: unknown): BeanReadFailure {
  const reason = (body as { error?: { reason?: unknown } } | null)?.error?.reason
  if (typeof reason === 'string' && reason in BEAN_PHOTO_ERRORS && reason !== 'offline') {
    return beanReadFailure(reason as BeanPhotoErrorReason)
  }
  if (status === 413) return beanReadFailure('photo_too_large')
  return beanReadFailure('service_unavailable')
}

/** 成功的回應長得對不對。對不上就當成服務的問題，不拿去填表單 */
export function parseReadSuccess(body: unknown): { fields: BeanReadFields, warning: string | null } | null {
  const b = body as { fields?: Record<string, unknown>, warning?: unknown } | null
  if (!b || typeof b.fields !== 'object' || b.fields === null) return null
  const f = b.fields
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const pick = (v: unknown) => {
    const p = v as { id?: unknown, name?: unknown } | null
    return p && typeof p.name === 'string' && p.name.trim()
      ? { id: typeof p.id === 'string' ? p.id : null, name: p.name.trim() }
      : null
  }
  const levels = ['light', 'medium_light', 'medium', 'medium_dark', 'dark']
  return {
    fields: {
      name: str(f.name),
      roaster: str(f.roaster),
      roast_date: str(f.roast_date),
      roast_date_options: Array.isArray(f.roast_date_options) ? f.roast_date_options.filter((d): d is string => typeof d === 'string') : [],
      roast_level: levels.includes(f.roast_level as string) ? f.roast_level as BeanFormValues['roast_level'] : null,
      country_id: str(f.country_id),
      region: str(f.region),
      processing_method: pick(f.processing_method),
      variety: pick(f.variety),
      official_notes: str(f.official_notes),
    },
    warning: str(b.warning),
  }
}
