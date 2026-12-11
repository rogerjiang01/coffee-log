// 豆子表單：類型（單品／配方）和拍豆袋辨識之間的規則（Roger 2026-12-11 實測 PR #4 後定的）。
//
// 1. 「使用者手動改過類型」只算**辨識結果出來之後**的切換，也就是使用者在修正 AI 的判斷。
//    辨識之前點過切換不算。所以這張表單第一次辨識時，類型一律照辨識結果。
//    編輯一支已經存成配方的豆子時，一開始就算手動選過（那是使用者存過的選擇）。
//    這個狀態不進暫存：重新整理之後，表單沒有辨識過，下一次辨識又是「第一次」
//    （原本存進暫存，辨識前點過一次「配方」再切回來，之後辨識判成配方也不會切過去）。
// 2. 填入的動畫只在填的那一次播。切換類型時，只有這次用辨識結果填了的欄位播；
//    其他欄位的浮現順序清掉，卡片重新顯示（配方的組成卡片是 v-if）時才不會重播。

import type { BeanType } from './bean.ts'
import type { BeanReadField } from './beanPhotoFill.ts'

export interface BeanTypeState {
  /** 辨識結果出來之後，使用者自己切換過類型 */
  corrected: boolean
  /** 這張表單辨識過（有結果） */
  hasRead: boolean
}

export function initialTypeState(initialType: BeanType | undefined): BeanTypeState {
  return { corrected: initialType === 'blend', hasRead: false }
}

/** 使用者點了類型切換。辨識之前點的不算修正 */
export function pickBeanType(state: BeanTypeState): void {
  if (state.hasRead) state.corrected = true
}

/** 辨識結果出來：回傳類型要不要跟著結果走 */
export function readBeanTypeResult(state: BeanTypeState): boolean {
  state.hasRead = true
  return !state.corrected
}

export type RevealOrder = Partial<Record<BeanReadField, number>>

/** 浮現的順序：這次填了的欄位照順序播，其他的不播（空的物件＝全部不播） */
export function revealOrderOf(filled: BeanReadField[]): RevealOrder {
  return Object.fromEntries(filled.map((field, i) => [field, i]))
}

// ── 浮現只播在這一次被 AI 填了值的欄位上，而且只播一次（Roger 2026-12-11 第二次實測 PR #4）─────────────
//
// 原本的標記是欄位名稱：產地的每一組共用 'components' 這一個標記，而且一直留著，
// 所以新增產地時新的一組（空的）一出現就照著播。現在：
//   - 產地一組一組記：這一次填進來的那幾組（物件本身）才播，之後新增的不在裡面
//   - 空白的欄位（顯示「選填」）一律不播
//   - 一組的 key 是那一組本身（componentKey），不是位置：刪掉產地 1，原本的產地 2 不會重新建立、不會重播
//   - 浮現播完就清掉（BeanForm 的 clearRevealLater）：之後卡片重新顯示也沒有東西可以播

/** 浮現要播多久（最後一欄開始的時間＋浮現＋光暈淡出），之後清掉標記 */
export function revealDuration(count: number, stagger: number, reveal: number, glow: number): number {
  return Math.max(0, count - 1) * stagger + reveal + glow + 100
}

/** 一般欄位：這一次有填、而且現在不是空白才播 */
export function fieldReveal(order: RevealOrder, field: BeanReadField, blank: boolean): number | null {
  if (blank) return null
  return order[field] ?? null
}

/**
 * 產地的一格（產國或補充）：這一組是這一次填進來的、而且這一格有值才播。
 * filled 存的是那幾組物件本身（不是位置）
 */
export function componentReveal(
  order: RevealOrder, filled: ReadonlySet<object>, component: object, value: string | null | undefined,
): number | null {
  if (!filled.has(component) || !value?.trim()) return null
  return order.components ?? null
}

const keys = new WeakMap<object, number>()
let nextKey = 0
/** v-for 的 key：一組一個固定的編號，刪掉前面的不會讓後面的換 key（不重新建立） */
export function componentKey(component: object): number {
  let key = keys.get(component)
  if (key === undefined) {
    key = ++nextKey
    keys.set(component, key)
  }
  return key
}
