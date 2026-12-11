// 豆子表單的欄位型別。放在 utils 讓 Nuxt 自動匯入——
// 元件 <script setup> 匯出的型別不會被自動匯入。
//
// roaster 的介面顯示文案是「咖啡店名」：台灣沒有「烘焙商／烘豆商」這個說法，
// 豆袋上寫的是咖啡店名或自家烘焙店名。資料庫欄位維持 roaster。
//
// region 是自由文字不是查表（《01》§3.4）：產區是開放集合，收不完，
// 且翻譯歧異嚴重（耶加雪菲／耶加雪夫／Yirgacheffe），用查表會失控。

import { restDayLabel, restDays } from './roast.ts'

/**
 * 豆子的類型（2026-12-11，《01》§3.4.1）：單品或配方，預設單品。
 * 單品有產國、產區、處理法、品種四欄；配方沒有這四欄，改成組成（BeanComponentValue），0 到多組
 */
export type BeanType = 'single_origin' | 'blend'

/** 配方的一組：產國（查 countries）＋補充（自由文字）。不記比例 */
export interface BeanComponentValue {
  country_id: string | null
  note: string
}

export interface BeanFormValues {
  bean_type: BeanType
  name: string
  roaster: string
  roast_date: string
  roast_level: RoastLevel | null
  country_id: string | null
  region: string
  processing_method_id: string | null
  variety_id: string | null
  official_notes: string
  /**
   * 配方的組成。**切換類型時不清空**：單品的四欄與組成同時留在表單裡，
   * 切回單品就是切換前的內容；按下儲存時才只存當下選的類型（beanTypeColumns、componentInsertRows）
   */
  components: BeanComponentValue[]
}

export const emptyComponent = (): BeanComponentValue => ({ country_id: null, note: '' })

/** 產國和補充只要有一個有填，那一組就存；兩個都空就不存（《01》§3.4.1） */
export const hasComponentContent = (c: BeanComponentValue) => c.country_id !== null || !!c.note.trim()

/**
 * 從單品切到配方時的組成 1（Roger 2026-12-11）：產國放進產國，產區、處理法、品種用空格合併成補充。
 * 處理法、品種是名稱（表單裡存的是 id，名稱由呼叫端查好）。全部都空時是一組空的
 */
export function singleToComponent(
  values: Pick<BeanFormValues, 'country_id' | 'region'>,
  names: { processing: string | null, variety: string | null },
): BeanComponentValue {
  const note = [values.region, names.processing, names.variety]
    .map(part => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ')
  return { country_id: values.country_id, note }
}

/**
 * 儲存時 beans 上和類型有關的欄位：存成配方時單品的四欄一律是空值（資料庫有 check 擋住）。
 * 空字串一律轉 null，和其他欄位一樣
 */
export function beanTypeColumns(values: BeanFormValues) {
  const blend = values.bean_type === 'blend'
  return {
    bean_type: values.bean_type,
    country_id: blend ? null : values.country_id,
    region: blend ? null : (values.region.trim() || null),
    processing_method_id: blend ? null : values.processing_method_id,
    variety_id: blend ? null : values.variety_id,
  }
}

/**
 * 要寫進 bean_components 的列。單品沒有組成（回空陣列：存成單品時刪掉這支豆子的組成）；
 * 配方只存有內容的組，第幾組照畫面上剩下的順序重新從 1 編
 */
export function componentInsertRows(beanId: string, userId: string, values: BeanFormValues) {
  if (values.bean_type !== 'blend') return []
  return values.components.filter(hasComponentContent).map((c, i) => ({
    bean_id: beanId,
    user_id: userId,
    component_index: i + 1,
    country_id: c.country_id,
    note: c.note.trim() || null,
  }))
}

/** 讀回來的組成（bean_components 加上產國名稱） */
export interface BeanComponentRow {
  component_index: number
  note: string | null
  countries: { name_zh: string } | null
}

/**
 * 豆子詳情、結算頁的唯讀列（2026-12-11）：每組一列，標籤「產地 1」「產地 2」（2026-12-11 第二版，原本是「組成 N」），值是「產國 補充」（例如「衣索比亞 日曬」）。
 * 沒有內容的組不列；編號照列出來的順序
 */
export function componentReadonlyRows(rows: readonly BeanComponentRow[] | null | undefined): { label: string, value: string }[] {
  return [...(rows ?? [])]
    .sort((a, b) => a.component_index - b.component_index)
    .map(row => [row.countries?.name_zh, row.note].map(part => part?.trim() ?? '').filter(Boolean).join(' '))
    .filter(Boolean)
    .map((value, i) => ({ label: `產地 ${i + 1}`, value }))
}

/**
 * 豆子列表第二行的養豆（2026-11-27，《03》§4.5.2）：寫法照 restDayLabel（「養豆第 N 天」、0 是「烘焙當天」），
 * 算不出來就不顯示。**已喝完的豆子不顯示**，和豆子詳情一致（《04》「養豆天數」）。
 */
export function beanListRest(roastDate: string | null | undefined, isFinished: boolean, now: Date = new Date()): string | null {
  if (isFinished) return null
  return restDayLabel(restDays(roastDate, now))
}

/**
 * 豆子列表每一列的無障礙名稱：看得到的文字全部在裡面（WCAG 2.5.3），用「，」隔開讓報讀停頓。
 * 連結通往豆子詳情，不是編輯，所以開頭不加動詞（器材列表的開頭是「編輯」，equipmentRowLabel）
 */
export function beanRowLabel(parts: { name: string, roaster: string | null, rest: string | null }): string {
  return [parts.name, parts.roaster?.trim() || null, parts.rest].filter(Boolean).join('，')
}
