// 拍豆袋辨識（V2，2026-12-10）：辨識結果 → 豆子表單。前端的純函式（BeanForm 用；tests/unit/bean-photo-fill.test.ts）。
//
// 規則（Roger 2026-12-10，《02》§9.1、《03》§4.26）：
//   - **結果只填空白的欄位**。已經有值的欄位不動，不論是原本就有的、還是辨識進行中使用者自己打的
//   - 處理法、品種對不上現有選項時（id 是 null）：畫面上直接顯示名稱，**按儲存時才建立成自訂選項**
//   - 有兩個以上的烘焙日期時先填第一個，其餘的留給烘焙日期的選單
//   - 累計 4 張照片之後不再顯示辨識按鈕；沒有空白欄位時「拍攝照片以填寫空白欄位」不顯示
//
// 配方豆（2026-12-11，《02》§9.1）：伺服器回類型與一份產地清單。
//   - 類型由表單決定要不要跟著改（使用者手動切換過就不改，BeanForm）；這裡照**表單當下的類型**填
//   - 單品：從第一個產地填產國、產區（產區＋莊園）、處理法、品種，和以前一樣
//   - 配方：組成還是空的時候，每個產地一組：產國＋補充（產區、處理法、品種、莊園用空格合併）。組成已經有內容就不動

import { hasComponentContent, type BeanComponentValue, type BeanFormValues, type BeanType } from './bean.ts'
import { BEAN_PHOTO_ERRORS, BEAN_PHOTO_ACTION_LABELS, type BeanPhotoAction, type BeanPhotoErrorReason } from './beanPhotoMessages.ts'
import { PHOTO_PROCESS_MESSAGES, photoProcessReason } from './image.ts'

/** 表單上由上而下的順序：結果浮現時照這個順序錯開 */
export const BEAN_READ_FIELDS = [
  'name', 'roaster', 'roast_date', 'roast_level', 'country_id', 'region', 'processing', 'variety', 'components', 'official_notes',
] as const

/** 只有單品才有的欄位（配方沒有這四欄） */
const SINGLE_ONLY: readonly BeanReadField[] = ['country_id', 'region', 'processing', 'variety']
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
  bean_type: BeanType
  origins: BeanReadOrigin[]
  official_notes: string | null
}

/** 一個產地（server/utils/beanPhotoRead.ts 的 ReadOrigin） */
export interface BeanReadOrigin {
  country_id: string | null
  region: string | null
  processing_method: { id: string | null, name: string } | null
  variety: { id: string | null, name: string } | null
  estate: string | null
}

const join = (...parts: (string | null | undefined)[]) => parts.map(p => p?.trim() ?? '').filter(Boolean).join(' ')

/** 單品的產區：產區＋莊園（和以前「產區欄位放產區、莊園、合作社」一樣） */
export const originRegion = (o: BeanReadOrigin) => join(o.region, o.estate)

/** 配方的一組：產國＋補充（產區、處理法、品種、莊園用空格合併，Roger 2026-12-11） */
export const originComponent = (o: BeanReadOrigin): BeanComponentValue => ({
  country_id: o.country_id,
  note: join(o.region, o.processing_method?.name, o.variety?.name, o.estate),
})

const blankText = (v: string | null | undefined) => !v || !v.trim()

export function isBeanFieldBlank(field: BeanReadField, values: BeanFormValues, pending: PendingLookups): boolean {
  // 不屬於當下類型的欄位不算空白：畫面上沒有它，也不會填它
  const blend = values.bean_type === 'blend'
  if (blend && SINGLE_ONLY.includes(field)) return false
  if (!blend && field === 'components') return false
  switch (field) {
    case 'components': return !values.components.some(hasComponentContent)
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
  // 單品：第一個產地（配方的話這四欄不算空白，fill 直接跳過）
  const first = fields.origins[0]
  fill('country_id', !!first?.country_id, () => { values.country_id = first!.country_id })
  fill('region', !!first && !!originRegion(first), () => { values.region = originRegion(first!) })
  fill('processing', !!first?.processing_method, () => {
    const pick = first!.processing_method!
    if (pick.id) values.processing_method_id = pick.id
    else pending.processing = pick.name
  })
  fill('variety', !!first?.variety, () => {
    const pick = first!.variety!
    if (pick.id) values.variety_id = pick.id
    else pending.variety = pick.name
  })
  // 配方：每個產地一組（處理法、品種寫名稱進補充：補充是自由文字，不建自訂選項）
  const components = fields.origins.map(originComponent).filter(hasComponentContent)
  fill('components', components.length > 0, () => { values.components = components })
  fill('official_notes', text(fields.official_notes), () => { values.official_notes = fields.official_notes!.trim() })
  return filled.sort((a, b) => BEAN_READ_FIELDS.indexOf(a) - BEAN_READ_FIELDS.indexOf(b))
}

/**
 * 切換類型時沿用最近一次辨識的產地（Roger 2026-12-11 審 PR #4）：切到單品用第一筆，切到配方每一筆一組組成。
 * 規則和 applyReadFields 一樣——只填新類型**現在還是空白**的欄位，已經有內容的一律不覆蓋。
 * 先切換 values.bean_type 再呼叫（不屬於當下類型的欄位不算空白）
 */
export function applyReadOrigins(values: BeanFormValues, pending: PendingLookups, origins: BeanReadOrigin[]): BeanReadField[] {
  if (!origins.length) return []
  return applyReadFields(values, pending, {
    name: null, roaster: null, roast_date: null, roast_date_options: [], roast_level: null,
    bean_type: values.bean_type, origins, official_notes: null,
  })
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
  /** 伺服器的原因，或送出前壓縮照片就失敗（photo_too_large_local、photo_unprocessable，只有前端） */
  reason: BeanPhotoErrorReason | 'photo_too_large_local' | 'photo_unprocessable'
  message: string
  action: BeanPhotoAction | null
  /** 按鈕上的字（「重試」「重新拍攝」），沒有按鈕是 null */
  actionLabel: string | null
}

export function beanReadFailure(reason: BeanPhotoErrorReason): BeanReadFailure {
  const { message, action } = BEAN_PHOTO_ERRORS[reason]
  return { reason, message, action, actionLabel: action ? BEAN_PHOTO_ACTION_LABELS[action] : null }
}

/**
 * 送出前壓縮照片就失敗（utils/image.ts）。依原因分開，訊息和封面那邊同一句（2026-12-11）：
 * 瀏覽器解不開的格式才是「不支援此照片格式」；畫布、轉檔失敗是裝置暫時無法處理，不是格式的問題。
 * 三種都配「重新拍攝」：沒有壓縮好的照片可以重送
 */
export function beanReadFailureFromPhoto(error: unknown): BeanReadFailure {
  const reason = photoProcessReason(error)
  if (reason === 'unsupported') return beanReadFailure('unsupported_photo')
  const action: BeanPhotoAction = 'retake'
  return {
    reason: reason === 'too_large' ? 'photo_too_large_local' : 'photo_unprocessable',
    message: PHOTO_PROCESS_MESSAGES[reason],
    action,
    actionLabel: BEAN_PHOTO_ACTION_LABELS[action],
  }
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
  const origins = Array.isArray(f.origins)
    ? f.origins.filter((o): o is Record<string, unknown> => !!o && typeof o === 'object').map(o => ({
        country_id: str(o.country_id),
        region: str(o.region),
        processing_method: pick(o.processing_method),
        variety: pick(o.variety),
        estate: str(o.estate),
      }))
    : []
  return {
    fields: {
      name: str(f.name),
      roaster: str(f.roaster),
      roast_date: str(f.roast_date),
      roast_date_options: Array.isArray(f.roast_date_options) ? f.roast_date_options.filter((d): d is string => typeof d === 'string') : [],
      roast_level: levels.includes(f.roast_level as string) ? f.roast_level as BeanFormValues['roast_level'] : null,
      bean_type: f.bean_type === 'blend' ? 'blend' : 'single_origin',
      origins,
      official_notes: str(f.official_notes),
    },
    warning: str(b.warning),
  }
}
