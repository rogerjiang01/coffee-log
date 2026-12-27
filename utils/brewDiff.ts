// 和比較對象的差異（《01-資料庫規格》§8、《02-功能規格》§7）。
// 比較對象怎麼選見 utils/compareTarget.ts。
//
// **不存進資料庫，一律即時計算。** 存下來會在來源紀錄被編輯時失準。
//
// **兩邊都有值才比較，一邊沒填就略過**（2026-10-06 決定）。比較對象不一定是複製來源了——
// 同一支豆子的上一杯可能只記了粉重，列出一排「沒填 → 92 °C」只是在說兩筆記得詳細程度不同，
// 不是使用者做了調整。
//
// 比對範圍僅限以下欄位，其餘不比對：
//   dose、water_temp、water_type、grind_setting、grinder_id、dripper_id、kettle_id、
//   brew_method_id、total_time，以及 brew_steps 的整體結構
//   （段數、各段累積水量、悶蒸時間、各段停水時長）。
//
// 這個功能的意義：使用者不需要多做任何事，只是照原本的動線複製、改數字、
// 儲存，系統就在背後留下他的調整軌跡。
//
// 一串值（各段累積水量、各段停水時長）用 VALUE_SLASH 分隔：半形斜線，前後各一個窄空格（2026-12-09，《04》「N / M 杯」）。

import { THIN_SPACE, VALUE_SLASH } from './valueSlash.ts'
import { waterTempLabel } from './waterTemp.ts'

export interface BrewDiff {
  field: string
  label: string
  before: string
  after: string
}

/** 比對用的一筆紀錄。名稱欄位供顯示，id 欄位供比對。 */
export interface DiffSubject {
  dose: number | null
  water_temp: number | null
  /** 使用水（2026-12-21）：自由文字。空字串當成沒填 */
  water_type?: string | null
  grind_setting: number | null
  total_time: number | null
  grinder_id: string | null
  dripper_id: string | null
  kettle_id: string | null
  brew_method_id: string | null
  grinderName: string | null
  dripperName: string | null
  kettleName: string | null
  methodName: string | null
  steps: StepRow[]
}

function num(value: number | null, unit = '') {
  if (value === null) return '沒填'
  // numeric 欄位讀回來可能是 15.0，去掉無意義的尾數
  const text = String(Number(value))
  return unit ? `${text}${unit}` : text
}

function name(value: string | null) {
  return value ?? '沒填'
}

/**
 * 比較用的分段，和畫面上顯示的是同一組。先過 toStepInputs：舊的碼錶紀錄，悶蒸的注水與停水在那裡加成悶蒸時間（2026-12-25）。
 * 舊紀錄的攪拌段先併進相鄰的段（withoutStir）——和紀錄詳情、分享頁、表單顯示的是同一組段。
 * 不併的話，畫面上是三段，差異卻寫「3 段 → 4 段」，多出來的那一段是畫面上看不到的攪拌段（2026-11-16）。
 */
function sortedSteps(steps: StepRow[]) {
  return toStepRows(withoutStir(toStepInputs(steps)))
}

/** 悶蒸（第一段、step_type = 'bloom'）。沒有悶蒸的分段（四六法）是 null */
function bloomOf(steps: StepRow[]) {
  return steps[0]?.step_type === 'bloom' ? steps[0] : null
}

/** 各段累積水量的顯示字串。沒填的位置寫「—」，不能變成 0（Number(null) 是 0） */
function waterText(steps: StepRow[]) {
  return steps.map(step => (step.cumulative_water === null ? '—' : Number(step.cumulative_water))).join(VALUE_SLASH)
}

/**
 * 各段停水時長的顯示字串。資料庫存的就是這個數字，不必反推。
 * 最後一段永遠沒有停留（沒有下一注），尾端的空值不列出來。
 */
function holdSecondsText(steps: StepRow[]) {
  const values = steps.map(step => step.hold_seconds)
  while (values.length && values.at(-1) === null) values.pop()
  return values.map(value => (value === null ? '—' : value)).join(VALUE_SLASH)
}

export function computeBrewDiff(after: DiffSubject, before: DiffSubject): BrewDiff[] {
  const diffs: BrewDiff[] = []

  const push = (field: string, label: string, b: string, a: string) => {
    if (b !== a) diffs.push({ field, label, before: b, after: a })
  }
  const both = (b: unknown, a: unknown) => b !== null && b !== undefined && a !== null && a !== undefined

  if (both(before.dose, after.dose)) push('dose', '粉重', num(before.dose, ' g'), num(after.dose, ' g'))
  if (both(before.water_temp, after.water_temp)) push('water_temp', '水溫', waterTempLabel(before.water_temp)!, waterTempLabel(after.water_temp)!)
  // 使用水：自由文字，前後空白去掉之後比；兩邊都有值而且不同才列（和其他欄位同一個規則）。
  // 一段自由文字：比較區照一般的值斷行，不放進 NAME_FIELDS（名稱的斷行規則不拆英文詞，320 寬會從字中間斷）
  const typeBefore = before.water_type?.trim() || null
  const typeAfter = after.water_type?.trim() || null
  if (both(typeBefore, typeAfter)) push('water_type', '使用水', typeBefore!, typeAfter!)
  if (both(before.grind_setting, after.grind_setting)) push('grind_setting', '研磨刻度', num(before.grind_setting), num(after.grind_setting))

  // 器材與手法比對 id，顯示名稱——同名的不同筆器材仍是不同器材
  const equipment = [
    ['grinder_id', '磨豆機', before.grinder_id, after.grinder_id, before.grinderName, after.grinderName],
    ['dripper_id', '濾杯', before.dripper_id, after.dripper_id, before.dripperName, after.dripperName],
    ['kettle_id', '手沖壺', before.kettle_id, after.kettle_id, before.kettleName, after.kettleName],
    ['brew_method_id', '沖煮手法', before.brew_method_id, after.brew_method_id, before.methodName, after.methodName],
  ] as const
  for (const [field, label, b, a, bName, aName] of equipment) {
    if (both(b, a) && b !== a) diffs.push({ field, label, before: name(bName), after: name(aName) })
  }

  if (both(before.total_time, after.total_time)) {
    push('total_time', '沖煮時間', secondsToClock(before.total_time!), secondsToClock(after.total_time!))
  }

  // 分段結構：段數、各段累積水量、悶蒸時間、各段停水時長，分開列。一邊沒有分段就整組略過
  const beforeSteps = sortedSteps(before.steps)
  const afterSteps = sortedSteps(after.steps)
  if (!beforeSteps.length || !afterSteps.length) return diffs

  push('step_count', '段數', `${beforeSteps.length} 段`, `${afterSteps.length} 段`)

  // 水量可以沒填（2026-12-26）：空的位置寫「—」，有一邊全部空著就不列
  const hasWater = (steps: StepRow[]) => steps.some(step => step.cumulative_water !== null)
  if (hasWater(beforeSteps) && hasWater(afterSteps)) push('step_water', '各段累積水量', waterText(beforeSteps), waterText(afterSteps))

  // 分段時間是可選的進階參數（分段注水區的「記錄悶蒸與停水」預設關閉），
  // 沒記錄的 hold_seconds 全是 null。兩邊都有記錄才比對。
  // 悶蒸時間含注水、停水時長不含，是兩種時間：悶蒸自己一列，各段停水時長從第 1 段開始（2026-12-25）
  const bloomBefore = bloomOf(beforeSteps)
  const bloomAfter = bloomOf(afterSteps)
  if (both(bloomBefore?.hold_seconds, bloomAfter?.hold_seconds)) {
    push('bloom_time', '悶蒸時間', num(bloomBefore!.hold_seconds, ' 秒'), num(bloomAfter!.hold_seconds, ' 秒'))
  }
  const poursBefore = bloomBefore ? beforeSteps.slice(1) : beforeSteps
  const poursAfter = bloomAfter ? afterSteps.slice(1) : afterSteps
  if (hasStepTiming(poursBefore) && hasStepTiming(poursAfter)) {
    push('step_time', '各段停水時長', holdSecondsText(poursBefore), holdSecondsText(poursAfter))
  }

  return diffs
}

/**
 * 評分那一列（紀錄詳情與結算頁）。兩邊都有評分才有，相同也列出——
 * 「參數和 M/D 那一杯相同」時，評分那一列照樣顯示。它不是參數，不算進「有改參數」。
 */
export function ratingDiff(before: number | null | undefined, after: number | null | undefined): BrewDiff | null {
  if (before === null || before === undefined || after === null || after === undefined) return null
  return { field: 'rating', label: '評分', before: String(before), after: String(after) }
}

/**
 * 比較區的一個值切成可以在中間斷行的幾段（《03》§4.7 的斷行，BrewCompareSection 在每一段之間放 <wbr>、每一段不斷行）：
 * 「45 / 105 / 165」→「45 /」「 105 /」「 165」（空白是窄空格）。
 *   - 斜線和前面的窄空格留在前一段的尾巴：斷在斜線之後，不會有一行以斜線開頭
 *   - 斜線後面的窄空格放在下一段的開頭：斷行時它在下一行的最前面（比較區靠右對齊，看不出來），
 *     不會留在行尾把右緣往左推（2026-12-09；放在行尾時 320px 量到差 2px，窄空格不像一般空格會在行尾被吃掉）
 * 數字與單位之間的空格（「15 g」「92 °C」「3 段」「30 秒」）換成不斷行的空格；其他空格（型號、器材名稱）照常可以斷。
 * 只有一段的值（器材名稱、「15 g」）BrewCompareSection 不加不斷行，照常在空格處斷。
 */
export function diffValueChunks(value: string): string[] {
  const parts = value.replace(/(\d) (?=(?:g|°C|段|秒)(?:\u2009\/|$))/g, '$1\u00A0').split(VALUE_SLASH)
  const last = parts.length - 1
  return parts.map((part, i) => `${i ? THIN_SPACE : ''}${part}${i < last ? `${THIN_SPACE}/` : ''}`)
}
