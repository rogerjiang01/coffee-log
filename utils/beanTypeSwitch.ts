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
