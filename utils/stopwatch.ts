// 碼錶（2026-12-14，第一階段「記錄」；《02》§5「碼錶」、《03》§4.28）。
//
// **三種情況**（2026-12-15 加上準備）：
//   沒開         null：頁首是「開始沖煮」
//   準備         STOPWATCH_READY：按了「開始沖煮」、碼錶打開了，**還沒開始計時**（0:00）。按大按鈕才開始。
//                不寫暫存（stopwatchToStore）：收起就是關掉，重新整理之後也沒有
//   計時、結束   StopwatchState：開始的時間戳記與切換紀錄，寫進暫存
//
// **一律用時間戳記算，不累加計時器。** 狀態只有三樣東西：開始的時間、每一次切換的時間、結束的時間。
// 畫面上的每一個數字都是從這三樣現算出來的——頁面被關掉、iOS 把分頁收掉、計時器在背景被暫停，
// 回來時照樣算得出正確的時間。
//
// 切換的順序固定：開始時是注水（第一段），之後每按一下就在注水與停水之間換一次。
//   switches 的第 0、2、4… 個：注水 → 停水（這一段注完）
//   switches 的第 1、3、5… 個：停水 → 注水（下一段開始）
//
// **秒數**：每一個時間點先換成「離開始幾秒」的整數（四捨五入），各段秒數用相鄰兩個時間點相減。
// 相減的結果首尾相接，所以各段加起來一定等於總時間，不會因為各自四捨五入而差一秒。

import { stepLabel, type StepInput, type StepType } from './brewSteps.ts'

export type StopwatchPhase = 'pour' | 'hold'

export interface StopwatchState {
  /** 準備狀態按下大按鈕（開始注水）的時間（毫秒）。這一刻是總時間 0:00。按「開始沖煮」只打開碼錶，不計時（2026-12-15） */
  startedAt: number
  /** 每一次切換的時間（毫秒），由舊到新 */
  switches: number[]
  /** 按下「結束沖煮」的時間；還在計時是 null。「繼續計時」把它清回 null（碼錶沒停過） */
  endedAt: number | null
}

/** 一段：注水幾秒、之後停水幾秒 */
export interface StopwatchLap {
  pour: number
  /**
   * 注完之後停了幾秒。最後一段：還在注水（或在注水中結束）是 null；
   * 在停水中結束時是最後一注之後到結束的時間——摘要寫成「滴漏」，填入紀錄時不存
   */
  hold: number | null
}

export interface StopwatchReading {
  /** 總時間（秒）：開始到現在，結束了就是開始到結束 */
  total: number
  /** 目前是注水還是停水 */
  phase: StopwatchPhase
  /** 目前這個狀態已經過了幾秒 */
  phaseSeconds: number
  /** 每一段，最後一個是目前這一段 */
  laps: StopwatchLap[]
}

/** 準備：碼錶打開了、還沒開始計時（2026-12-15） */
export const STOPWATCH_READY = 'ready' as const
/** 碼錶打開之後的狀態：準備，或計時（含結束） */
export type StopwatchMode = typeof STOPWATCH_READY | StopwatchState

/** 開始計時：準備狀態按大按鈕的那一刻是 0:00、第一段的注水中 */
export function startStopwatch(now: number): StopwatchState {
  return { startedAt: now, switches: [], endedAt: null }
}

/** 時間點 → 離開始幾秒（整數，四捨五入）。早於開始的一律當 0 */
function secondOf(state: StopwatchState, at: number): number {
  return Math.max(0, Math.round((at - state.startedAt) / 1000))
}

export function readStopwatch(state: StopwatchState, now: number): StopwatchReading {
  const marks = state.switches.map(at => secondOf(state, at))
  // 時鐘被往回調、或切換比 now 還晚（另一個分頁寫進來的）：總時間不會比最後一次切換短
  const total = Math.max(secondOf(state, state.endedAt ?? now), marks.at(-1) ?? 0)

  const laps: StopwatchLap[] = []
  let pourStart = 0
  for (let k = 0; ; k += 2) {
    const pourEnd = marks[k] ?? total
    const holdEnd = k < marks.length ? (marks[k + 1] ?? total) : null
    laps.push({ pour: pourEnd - pourStart, hold: holdEnd === null ? null : holdEnd - pourEnd })
    if (k + 1 >= marks.length) break
    pourStart = marks[k + 1]!
  }

  return {
    total,
    phase: marks.length % 2 === 0 ? 'pour' : 'hold',
    phaseSeconds: total - (marks.at(-1) ?? 0),
    laps,
  }
}

/** 大按鈕：準備時開始計時；計時中注水 ↔ 停水。結束之後不能再切 */
export function pressMain(mode: StopwatchMode, now: number): StopwatchState {
  return mode === STOPWATCH_READY ? startStopwatch(now) : switchPhase(mode, now)
}

/** 注水 ↔ 停水。結束之後不能再切 */
export function switchPhase(state: StopwatchState, now: number): StopwatchState {
  if (state.endedAt !== null) return state
  // 時鐘往回調時不讓切換點倒退：順序錯了，相減就會出現負的秒數
  const at = Math.max(now, state.switches.at(-1) ?? state.startedAt)
  return { ...state, switches: [...state.switches, at] }
}

/**
 * 復原上一動作：撤銷最後一次切換，時間照走（被撤銷的那段時間併回前一個狀態）。
 * 第一次注水、還沒有任何切換時，回到準備（2026-12-15）：0:00、不計時、暫存清掉——按錯「開始注水」就從這裡退。
 * 結束之後不能復原（要接著量是「繼續計時」）
 */
export function undoSwitch(state: StopwatchState): StopwatchMode {
  if (state.endedAt !== null) return state
  if (!state.switches.length) return STOPWATCH_READY
  return { ...state, switches: state.switches.slice(0, -1) }
}

/** 計時中一律可以復原（沒有切換時是回到準備），所以按鈕不會停用 */
export function canUndo(state: StopwatchState): boolean {
  return state.endedAt === null
}

/** 重新計時（沖煮完成的文字按鈕，2026-12-15）：回到準備，這次量的時間不保留 */
export function restartStopwatch(): StopwatchMode {
  return STOPWATCH_READY
}

/** 要寫進暫存的東西：準備狀態不寫（沒開、準備都是 null，暫存的 key 會被移除） */
export function stopwatchToStore(mode: StopwatchMode | null): StopwatchState | null {
  return mode === null || mode === STOPWATCH_READY ? null : mode
}

export function endStopwatch(state: StopwatchState, now: number): StopwatchState {
  if (state.endedAt !== null) return state
  return { ...state, endedAt: Math.max(now, state.switches.at(-1) ?? state.startedAt) }
}

/** 繼續計時＝撤銷結束：碼錶沒停過，時間照實際經過的算 */
export function resumeStopwatch(state: StopwatchState): StopwatchState {
  return { ...state, endedAt: null }
}

/**
 * 碼錶上每一段的名稱，照 stepLabel（「悶蒸」「第 N 段」）。
 * 第一段是什麼由表單決定：表單第一段是悶蒸（預設）就是「悶蒸」；四六法這種第一段不是悶蒸的手法，從「第 1 段」數起——
 * 填入紀錄時第一段沿用表單的類型（stepsFromStopwatch），名稱因此和填進去之後一致
 */
export function stopwatchLapLabel(firstStepType: StepType, index: number): string {
  const types = Array.from({ length: index + 1 }, (_, i) => ({ stepType: (i === 0 ? firstStepType : 'pour') as StepType }))
  return stepLabel(types, index)
}

/**
 * 填入紀錄：碼錶的段 → 表單的分段。
 *
 *   段數以碼錶為準：表單多出來的段刪掉，不夠的補上
 *   同一個位置兩邊都有的段：累積水量與備註保留；新補的段水量留空、沒有備註
 *   第一段的類型沿用表單的，表單沒有段就是悶蒸；其他一律是一般段
 *   每一段的停水時長、注水秒數用碼錶的；最後一段的停水時長照舊是 null（滴漏不存，由沖煮時間推算）
 */
export function stepsFromStopwatch(form: StepInput[], laps: StopwatchLap[]): StepInput[] {
  return laps.map((lap, index) => {
    const kept = form[index]
    return {
      stepType: index === 0 ? (kept?.stepType ?? 'bloom') : 'pour',
      cumulativeWater: kept?.cumulativeWater ?? null,
      holdSeconds: index === laps.length - 1 ? null : lap.hold,
      pourSeconds: lap.pour,
      note: kept?.note ?? '',
    }
  })
}

/**
 * 碼錶狀態的暫存 key：跟著那一張表單的暫存走（draft:brew:new → draft:stopwatch:brew:new），
 * 實際寫進 localStorage 時再經過 useScopedDraftKey 加上使用者 id。用 draft: 開頭，
 * 所以 7 天沒動會被 sweepExpiredDrafts 清掉、登出時跟著 clearAllDrafts 清掉
 */
export function stopwatchDraftKey(formDraftKey: string): string {
  return `draft:stopwatch:${formDraftKey.replace(/^draft:/, '')}`
}

/** 讀回來的東西是不是一份完整的碼錶狀態（壞掉、改版前的格式一律當作沒有） */
export function isStopwatchState(value: unknown): value is StopwatchState {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.startedAt === 'number' && Number.isFinite(v.startedAt)
    && Array.isArray(v.switches) && v.switches.every(at => typeof at === 'number' && Number.isFinite(at))
    && (v.endedAt === null || (typeof v.endedAt === 'number' && Number.isFinite(v.endedAt)))
}
