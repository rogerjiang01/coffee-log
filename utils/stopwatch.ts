// 碼錶（2026-12-14，第一階段「記錄」；《02》§5「碼錶」、《03》§4.28）。
//
// **四種情況**（2026-12-15 加上準備；同日加上倒數）：
//   沒開         null：頁首是「開始沖煮」
//   準備         STOPWATCH_READY：按了「開始沖煮」、碼錶打開了，**還沒開始計時**（0:00）。按大按鈕開始倒數。
//                不寫暫存（stopwatchToStore）：收起就是關掉，重新整理之後也沒有
//   倒數         StopwatchCountdown：準備狀態按了大按鈕，3、2、1。只記按下的時間戳記，數字一樣現算（countdownLeft）。
//                倒數結束的那一刻（按下之後剛好 3 秒，settleCountdown）是 0:00、注水中。
//                倒數中按大按鈕＝中止、回到準備。和準備一樣不寫暫存：倒數中重新整理＝碼錶關掉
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

import { secondsToClock, stepLabel, withBloomTime, type StepInput, type StepType } from './brewSteps.ts'

export type StopwatchPhase = 'pour' | 'hold'

export interface StopwatchState {
  /** 總時間 0:00 的時間（毫秒）：準備狀態按下大按鈕之後剛好 3 秒（倒數結束）。按「開始沖煮」只打開碼錶，不計時（2026-12-15） */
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

/** 倒數幾秒（2026-12-15）：準備狀態按下大按鈕到 0:00 */
export const COUNTDOWN_SECONDS = 3

/** 倒數：準備狀態按下大按鈕的時間（毫秒）。0:00 是這個時間再加 COUNTDOWN_SECONDS 秒 */
export interface StopwatchCountdown {
  countdownAt: number
}

/** 碼錶打開之後的狀態：準備、倒數，或計時（含結束） */
export type StopwatchMode = typeof STOPWATCH_READY | StopwatchCountdown | StopwatchState

export function isCountdown(mode: StopwatchMode | null): mode is StopwatchCountdown {
  return mode !== null && typeof mode === 'object' && 'countdownAt' in mode
}

/** 倒數開始（準備狀態按大按鈕） */
export function beginCountdown(now: number): StopwatchCountdown {
  return { countdownAt: now }
}

/** 倒數到 0:00 的時間（毫秒） */
function countdownEnd(countdown: StopwatchCountdown): number {
  return countdown.countdownAt + COUNTDOWN_SECONDS * 1000
}

/**
 * 倒數畫面上的數字：3、2、1，每秒換一個。按下的那一刻是 3，滿 1 秒換 2、滿 2 秒換 1，滿 3 秒是 0（該開始計時了）。
 * 時鐘被往回調時不超過 3
 */
export function countdownLeft(countdown: StopwatchCountdown, now: number): number {
  const left = Math.ceil((countdownEnd(countdown) - now) / 1000)
  return Math.min(COUNTDOWN_SECONDS, Math.max(0, left))
}

/**
 * 倒數到了就開始計時：開始的時間是**按下之後剛好 3 秒**（不是程式發現倒數結束的那一刻）——
 * 計時器晚了、分頁在背景，0:00 都還是同一個時間點。還沒到、或不是倒數就原樣回傳
 */
export function settleCountdown(mode: StopwatchMode, now: number): StopwatchMode {
  if (!isCountdown(mode) || now < countdownEnd(mode)) return mode
  return startStopwatch(countdownEnd(mode))
}

/** 開始計時：倒數結束的那一刻是 0:00、第一段的注水中 */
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

/**
 * 大按鈕：準備時開始倒數；倒數中是中止、回到準備；計時中注水 ↔ 停水。結束之後不能再切。
 * 倒數已經到了（計時器還沒來得及換畫面）的那一下算計時中的第一次切換，不算中止
 */
export function pressMain(mode: StopwatchMode, now: number): StopwatchMode {
  if (mode === STOPWATCH_READY) return beginCountdown(now)
  const settled = settleCountdown(mode, now)
  if (isCountdown(settled)) return STOPWATCH_READY
  return switchPhase(settled as StopwatchState, now)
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
 * 第一次注水、還沒有任何切換時，回到準備（2026-12-15）：0:00、不計時、暫存清掉、不倒數——按錯「開始注水」就從這裡退。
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

/** 要寫進暫存的東西：準備、倒數不寫（沒開、準備、倒數都是 null，暫存的 key 會被移除） */
export function stopwatchToStore(mode: StopwatchMode | null): StopwatchState | null {
  return mode === null || mode === STOPWATCH_READY || isCountdown(mode) ? null : mode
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

// ── 悶蒸只有一個時間（2026-12-25，《02》§5「碼錶」4.）：從 0:00 數到下一段開始注水，按「開始停水」不歸零。
// 只影響顯示，碼錶記的時間戳記與各段的注水、停水不變；第一段不是悶蒸（四六法）時全部照舊。

/** 計時中，目前這一段是不是悶蒸 */
function inBloom(firstStepType: StepType, reading: StopwatchReading): boolean {
  return firstStepType === 'bloom' && reading.laps.length === 1
}

/** 目前這一段的名稱（準備狀態沒有 reading，是第一段）：悶蒸寫「悶蒸時間」 */
export function stopwatchCurrentLabel(firstStepType: StepType, reading: StopwatchReading | null): string {
  const index = reading ? reading.laps.length - 1 : 0
  return index === 0 && firstStepType === 'bloom' ? '悶蒸時間' : stopwatchLapLabel(firstStepType, index)
}

/** 目前這一段的秒數：悶蒸從開始注水接著數，其他段是目前這個狀態（注水或停水）經過的時間 */
export function stopwatchCurrentSeconds(firstStepType: StepType, reading: StopwatchReading): number {
  return inBloom(firstStepType, reading) ? reading.total : reading.phaseSeconds
}

/**
 * 完成的段與沖煮完成摘要的一列。
 *   悶蒸                    「悶蒸時間」　一個時間（注水＋停水）
 *   其他段                  「第 N 段」　「注水 m:ss　停水 m:ss」
 *   沖煮完成的最後一段      停水的部分寫「滴漏」；在注水中結束只寫注水。
 *                           只有悶蒸一段就結束也是這一種：沒有下一段，沒有悶蒸時間
 * last：這一段是沖煮完成的最後一段
 */
export function stopwatchLapRow(firstStepType: StepType, lap: StopwatchLap, index: number, last: boolean): { label: string, text: string } {
  if (index === 0 && firstStepType === 'bloom' && !last) {
    return { label: '悶蒸時間', text: secondsToClock(lap.pour + (lap.hold ?? 0)) }
  }
  const pour = `注水 ${secondsToClock(lap.pour)}`
  return {
    label: stopwatchLapLabel(firstStepType, index),
    text: lap.hold === null ? pour : `${pour}　${last ? '滴漏' : '停水'} ${secondsToClock(lap.hold)}`,
  }
}

/** 頁首計時膠囊的狀態與秒數。計時中的悶蒸寫「悶蒸 m:ss」；結束之後是最後一段的滴漏，在注水中結束是注水 */
export function stopwatchPillText(firstStepType: StepType, reading: StopwatchReading, ended: boolean): string {
  if (ended) {
    const last = reading.laps.at(-1)!
    return last.hold === null ? `注水 ${secondsToClock(last.pour)}` : `滴漏 ${secondsToClock(last.hold)}`
  }
  const name = inBloom(firstStepType, reading) ? '悶蒸' : reading.phase === 'pour' ? '注水' : '停水'
  return `${name} ${secondsToClock(stopwatchCurrentSeconds(firstStepType, reading))}`
}

/**
 * 填入紀錄：碼錶的段 → 表單的分段。
 *
 *   每一段的時間用碼錶的；同一個位置的累積水量與備註保留；新補的段水量留空、沒有備註
 *   表單比碼錶多的段：有水量或備註就留著、時間清空，都沒有就拿掉（2026-12-26；之前一律刪掉）
 *   第一段的類型沿用表單的，表單沒有段就是悶蒸；其他一律是一般段
 *   碼錶最後一段的停水時長照舊是 null（滴漏不存，由沖煮時間推算）
 *   悶蒸存悶蒸時間（注水＋停水），注水秒數是 null（withBloomTime，2026-12-25）
 */
export function stepsFromStopwatch(form: StepInput[], laps: StopwatchLap[]): StepInput[] {
  const timed = laps.map((lap, index): StepInput => {
    const kept = form[index]
    return {
      stepType: index === 0 ? (kept?.stepType ?? 'bloom') : 'pour',
      cumulativeWater: kept?.cumulativeWater ?? null,
      holdSeconds: index === laps.length - 1 ? null : lap.hold,
      pourSeconds: lap.pour,
      note: kept?.note ?? '',
    }
  })
  const extra = form.slice(laps.length)
    .filter(step => step.cumulativeWater !== null || step.note.trim())
    .map(step => ({ ...step, holdSeconds: null, pourSeconds: null }))
  return withBloomTime([...timed, ...extra])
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
