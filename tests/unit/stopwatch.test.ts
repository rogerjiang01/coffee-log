// 碼錶的計算（utils/stopwatch.ts，2026-12-14，《02》§5「碼錶」）。
//
// 守住五件事：準備狀態（2026-12-15：「開始沖煮」只打開、按大按鈕才計時、準備狀態不寫暫存）；
// 倒數（2026-12-15：按下到 0:00 剛好 3 秒、倒數中中止回到準備、倒數中不寫暫存）；一律用時間戳記算（不累加計時器）；各段秒數用相鄰兩個「離開始幾秒」的整數相減，
// 所以加起來一定等於總時間；填入紀錄的規則（段數以碼錶為準、水量與備註保留、最後一段的停水時長是 null）。

import {
  COUNTDOWN_SECONDS, STOPWATCH_READY, beginCountdown, canUndo, countdownLeft, endStopwatch, isCountdown, isStopwatchState, pressMain, readStopwatch,
  restartStopwatch, resumeStopwatch, settleCountdown, startStopwatch,
  stepsFromStopwatch, stopwatchCurrentLabel, stopwatchCurrentSeconds, stopwatchDraftKey, stopwatchLapLabel, stopwatchLapRow, stopwatchPillText, stopwatchToStore, switchPhase, undoSwitch,
  type StopwatchMode, type StopwatchState,
} from '../../utils/stopwatch.ts'
import { toStepRows, type StepInput } from '../../utils/brewSteps.ts'
import { createReport, equal } from '../helpers/report.mjs'

const T0 = Date.UTC(2026, 11, 14, 1, 0, 0)
const at = (seconds: number) => T0 + seconds * 1000
/** 依序在這些秒數切換 */
function run(switches: number[]): StopwatchState {
  return switches.reduce((state, s) => switchPhase(state, at(s)), startStopwatch(T0))
}
const sum = (laps: { pour: number, hold: number | null }[]) => laps.reduce((acc, lap) => acc + lap.pour + (lap.hold ?? 0), 0)
const step = (stepType: StepInput['stepType'], water: number | null, note = ''): StepInput =>
  ({ stepType, cumulativeWater: water, holdSeconds: null, pourSeconds: null, note })

export default function run_() {
  const r = createReport('碼錶的計算')

  r.section('準備 → 倒數 3 秒 → 開始（2026-12-15）')
  // 「開始沖煮」只打開碼錶，是準備狀態；按大按鈕先倒數 3、2、1，倒數結束的那一刻才是 0:00
  r.check(COUNTDOWN_SECONDS === 3, '倒數 3 秒')
  const counting = pressMain(STOPWATCH_READY, at(30))
  r.check(isCountdown(counting) && counting.countdownAt === at(30), '準備狀態按大按鈕：開始倒數（記下按下的時間），還沒開始計時')
  if (!isCountdown(counting)) throw new Error('應該是倒數')
  r.check(equal([0, 999, 1000, 1999, 2000, 2999].map(ms => countdownLeft(counting, at(30) + ms)), [3, 3, 2, 2, 1, 1]),
    '畫面上的數字：按下的那一刻 3，滿 1 秒 2、滿 2 秒 1')
  r.check(countdownLeft(counting, at(33)) === 0 && countdownLeft(counting, at(20)) === 3, '滿 3 秒是 0；時鐘往回調不超過 3')
  r.check(settleCountdown(counting, at(33) - 1) === counting, '還沒滿 3 秒：照樣在倒數')
  const begun = settleCountdown(counting, at(33)) as StopwatchState
  r.check(!isCountdown(begun) && begun.startedAt === at(33) && begun.switches.length === 0 && begun.endedAt === null,
    '按下到 0:00 剛好 3 秒：開始的時間是按下之後 3 秒（不是打開碼錶的時候）')
  const late = settleCountdown(counting, at(33) + 5400) as StopwatchState
  r.check(late.startedAt === at(33) && readStopwatch(late, at(33) + 5400).total === 5,
    '計時器晚了（分頁在背景 5.4 秒才發現）：開始的時間照樣是按下之後剛好 3 秒，總時間從那時算')
  const rb = readStopwatch(begun, at(33))
  r.check(rb.total === 0 && rb.phase === 'pour' && equal(rb.laps, [{ pour: 0, hold: null }]), '倒數結束的那一刻 0:00、第一段的注水中')
  r.check(readStopwatch(pressMain(begun, at(41)) as StopwatchState, at(41)).phase === 'hold', '開始之後大按鈕照舊是切換（注水 → 停水）')
  r.check(stopwatchToStore(STOPWATCH_READY) === null && stopwatchToStore(null) === null, '準備狀態不寫暫存（和沒開一樣是 null，暫存的 key 被移除）')
  r.check(stopwatchToStore(begun) === begun, '開始計時之後才寫暫存')
  r.check(!isStopwatchState(STOPWATCH_READY), '準備狀態不是一份碼錶狀態（讀回來時當作沒有）')

  r.section('倒數中：中止、不寫暫存（2026-12-15）')
  r.check(pressMain(counting, at(31)) === STOPWATCH_READY, '倒數中按大按鈕＝中止，回到準備')
  r.check(pressMain(counting, at(32.9)) === STOPWATCH_READY, '剩不到 1 秒時按：照樣是中止')
  const pressedLate = pressMain(counting, at(35))
  r.check(!isCountdown(pressedLate) && pressedLate !== STOPWATCH_READY && (pressedLate as StopwatchState).startedAt === at(33)
    && (pressedLate as StopwatchState).switches.length === 1,
    '倒數已經到了、畫面還沒換（計時器晚了）時按：算計時中的第一次切換（0:00 照樣是按下之後 3 秒），不是中止')
  r.check(stopwatchToStore(counting) === null, '倒數中不寫暫存：重新整理＝碼錶關掉，頁首是「開始沖煮」')
  r.check(!isStopwatchState(counting), '倒數不是一份碼錶狀態（就算寫進去了，讀回來也當作沒有）')
  r.check(isCountdown(beginCountdown(at(1))) && !isCountdown(STOPWATCH_READY) && !isCountdown(null) && !isCountdown(begun), 'isCountdown 只認倒數')

  r.section('倒數之後的各段秒數加總照舊等於總時間')
  {
    const settled = settleCountdown(pressMain(STOPWATCH_READY, at(-3)), at(0)) as StopwatchState
    const afterCountdown = [8, 40, 50, 68, 80].reduce((state, s) => switchPhase(state, at(s)), settled)
    const reading = readStopwatch(endStopwatch(afterCountdown, at(168)), at(200))
    r.check(settled.startedAt === T0 && reading.total === 168 && sum(reading.laps) === 168,
      `按下之後 3 秒是 0:00，各段加總 ${sum(reading.laps)} ＝ 總時間 ${reading.total}（倒數的 3 秒不算進總時間）`)
  }

  r.section('開始')
  const fresh = startStopwatch(T0)
  const r0 = readStopwatch(fresh, T0)
  r.check(r0.total === 0 && r0.phase === 'pour' && r0.phaseSeconds === 0 && equal(r0.laps, [{ pour: 0, hold: null }]),
    '按下的那一刻是總時間 0:00、第一段的注水中')
  r.check(readStopwatch(fresh, at(46)).total === 46 && readStopwatch(fresh, at(46)).phaseSeconds === 46, '沒切換時，注水中的時間就是總時間')

  r.section('切換：注水 → 停水 → 注水是新的一段')
  const two = run([8, 40, 50, 68])
  const r1 = readStopwatch(two, at(80))
  r.check(r1.phase === 'pour' && r1.phaseSeconds === 12 && r1.total === 80, `第 2 段注水中 12 秒（${r1.phase} ${r1.phaseSeconds}）`)
  r.check(equal(r1.laps, [{ pour: 8, hold: 32 }, { pour: 10, hold: 18 }, { pour: 12, hold: null }]),
    `完成兩段（注水 8 停水 32、注水 10 停水 18），目前這段注水 12：${JSON.stringify(r1.laps)}`)
  const holding = readStopwatch(run([8, 40, 50]), at(62))
  r.check(holding.phase === 'hold' && holding.phaseSeconds === 12 && holding.laps.length === 2 && holding.laps[1]!.hold === 12,
    '停水中：目前這段的停水是切到停水之後經過的時間')

  r.section('時間戳記，不累加計時器')
  // 鎖屏一分鐘再回來：中間沒有任何 tick，數字照樣對
  r.check(readStopwatch(two, at(80 + 60)).total === 140 && readStopwatch(two, at(80 + 60)).phaseSeconds === 72, '中間一分鐘沒有重畫，回來時總時間與這段的時間照樣對')
  // 時鐘被往回調：總時間不比最後一次切換短，切換點不倒退
  const back = switchPhase(run([30]), at(20))
  r.check(back.switches[1]! >= back.switches[0]! && readStopwatch(back, at(10)).total === 30, '時鐘往回調：切換點不倒退、總時間不比最後一次切換短')

  r.section('復原上一動作：可以連按；第一次注水時回到準備（2026-12-15）')
  const running = (mode: StopwatchMode): StopwatchState => {
    if (mode === STOPWATCH_READY || isCountdown(mode)) throw new Error('不該回到準備')
    return mode
  }
  let u = run([8, 40, 50])
  u = running(undoSwitch(u))
  r.check(equal(u.switches, [at(8), at(40)]) && readStopwatch(u, at(60)).phase === 'pour', '撤銷最後一次切換（回到第 1 段的注水中）')
  r.check(equal(readStopwatch(u, at(60)).laps.at(-1), { pour: 20, hold: null }), '時間照走：被撤銷的那段停水併回前一個狀態（第 1 段的注水 40 → 60）')
  u = running(undoSwitch(running(undoSwitch(u))))
  r.check(u.switches.length === 0 && u.startedAt === T0, '連按到第一次注水：開始的時間不變')
  r.check(readStopwatch(u, at(60)).total === 60 && equal(readStopwatch(u, at(60)).laps, [{ pour: 60, hold: null }]), '退回到第一次注水之後，第一段的注水從開始算到現在')
  r.check(canUndo(u), '第一次注水時「復原上一動作」照樣可以按（計時中不會停用）')
  const back0 = undoSwitch(u)
  r.check(back0 === STOPWATCH_READY && stopwatchToStore(back0) === null, '第一次注水、沒有切換時按復原：回到準備（不計時、暫存清掉）')
  r.check(back0 === STOPWATCH_READY && isCountdown(pressMain(back0, at(90))), '回到準備（不倒數）；再按大按鈕才重新倒數')
  r.check(readStopwatch(settleCountdown(pressMain(back0, at(90)), at(93)) as StopwatchState, at(93)).total === 0, '倒數完從 0:00 重新開始')

  r.section('結束：在注水中、在停水中')
  const endPour = endStopwatch(run([8, 40, 50, 68, 80, 100]), at(112))
  const ep = readStopwatch(endPour, at(500))
  r.check(ep.total === 112 && equal(ep.laps.at(-1), { pour: 12, hold: null }),
    `在注水中結束：最後一段的注水算到按下的那一刻，沒有滴漏（${JSON.stringify(ep.laps.at(-1))}）`)
  r.check(readStopwatch(endPour, at(9999)).total === 112, '結束之後時間不再走')
  const endHold = endStopwatch(run([8, 40, 50, 68, 80]), at(168))
  const eh = readStopwatch(endHold, at(168))
  r.check(eh.total === 168 && equal(eh.laps.at(-1), { pour: 12, hold: 88 }), `在停水中結束：最後一段的停水是滴漏 88 秒（${JSON.stringify(eh.laps.at(-1))}）`)
  r.check(switchPhase(endHold, at(200)) === endHold && !canUndo(endHold), '結束之後不能切換、不能復原')
  const resumed = resumeStopwatch(endHold)
  r.check(resumed.endedAt === null && readStopwatch(resumed, at(200)).total === 200, '繼續計時＝撤銷結束：碼錶沒停過，時間照實際經過的算')
  r.check(undoSwitch(endHold) === endHold, '結束之後按復原不會回到準備（要接著量是「繼續計時」）')
  const restarted = restartStopwatch()
  r.check(restarted === STOPWATCH_READY && stopwatchToStore(restarted) === null, '重新計時：回到準備，這次量的時間不保留（暫存清掉）')

  r.section('四捨五入之後，各段加起來一定等於總時間')
  // 每個切換點各自帶小數；各段若各自四捨五入，加總會差一秒。改成先把時間點換成整數秒再相減
  const ms = (ms: number) => T0 + ms
  const odd = [ms(7_500), ms(40_499), ms(50_500), ms(68_501), ms(79_499)].reduce((s, t) => switchPhase(s, t), startStopwatch(T0))
  const oddEnd = endStopwatch(odd, ms(167_500))
  const or = readStopwatch(oddEnd, ms(167_500))
  r.check(sum(or.laps) === or.total, `加總 ${sum(or.laps)} ＝ 總時間 ${or.total}`)
  r.check(equal(or.laps, [{ pour: 8, hold: 32 }, { pour: 11, hold: 18 }, { pour: 10, hold: 89 }]), `每個切換點先四捨五入（8、40、51、69、79、168）：${JSON.stringify(or.laps)}`)
  // 隨機的 500 組：每一組都相等
  let seed = 7
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let allEqual = true
  for (let i = 0; i < 500; i++) {
    let s = startStopwatch(T0)
    let t = T0
    for (let k = 0; k < Math.floor(rand() * 9); k++) s = switchPhase(s, (t += Math.floor(rand() * 40_000)))
    const end = rand() < 0.5 ? endStopwatch(s, t + Math.floor(rand() * 90_000)) : s
    const reading = readStopwatch(end, t + Math.floor(rand() * 90_000))
    if (sum(reading.laps) !== reading.total || reading.laps.some(l => l.pour < 0 || (l.hold ?? 0) < 0)) allEqual = false
  }
  r.check(allEqual, '隨機 500 組（毫秒任意）：加總都等於總時間、沒有負的秒數')

  r.section('名稱照 stepLabel')
  r.check(equal([0, 1, 2].map(i => stopwatchLapLabel('bloom', i)), ['悶蒸', '第 1 段', '第 2 段']), '表單第一段是悶蒸：悶蒸、第 1 段、第 2 段')
  r.check(equal([0, 1].map(i => stopwatchLapLabel('pour', i)), ['第 1 段', '第 2 段']), '四六法這種第一段不是悶蒸的：從第 1 段數起')

  r.section('悶蒸只有一個時間：按「開始停水」接著數，不歸零（2026-12-25）')
  const secondsAt = (first: 'bloom' | 'pour', switches: number[], now: number) => stopwatchCurrentSeconds(first, readStopwatch(run(switches), at(now)))
  r.check(secondsAt('bloom', [], 8) === 8 && secondsAt('bloom', [8], 8) === 8 && secondsAt('bloom', [8], 9) === 9 && secondsAt('bloom', [8], 20) === 20,
    '注水 8 秒按下「開始停水」：8 → 8 → 9 → 20，沒有回到 0')
  r.check(readStopwatch(run([8]), at(20)).phase === 'hold', '狀態照樣是停水中（膠囊與大按鈕照舊）')
  r.check(secondsAt('bloom', [8, 40], 46) === 6 && secondsAt('bloom', [8, 40, 50], 62) === 12, '第 1 段開始之後照舊：每次切換從 0 數起')
  r.check(secondsAt('pour', [8], 20) === 12, '四六法：第一段停水照舊從 0 數起（12，不是 20）')
  const undoHold = running(undoSwitch(run([8])))
  r.check(readStopwatch(undoHold, at(20)).phase === 'pour' && stopwatchCurrentSeconds('bloom', readStopwatch(undoHold, at(20))) === 20, '悶蒸停水中按復原：回到注水中，秒數照走')
  const undoPour = running(undoSwitch(run([8, 40])))
  r.check(stopwatchCurrentSeconds('bloom', readStopwatch(undoPour, at(46))) === 46 && stopwatchCurrentLabel('bloom', readStopwatch(undoPour, at(46))) === '悶蒸時間',
    '第 1 段注水中按復原：回到悶蒸，秒數是從頭算的 46，不是停水的 38')
  r.check(stopwatchCurrentLabel('bloom', null) === '悶蒸時間' && stopwatchCurrentLabel('bloom', readStopwatch(run([8, 40]), at(46))) === '第 1 段'
    && stopwatchCurrentLabel('pour', null) === '第 1 段', '段名：準備與悶蒸寫「悶蒸時間」，之後是第 1 段；四六法是第 1 段')
  const summaryOf = (first: 'bloom' | 'pour', list: typeof eh.laps) => list.map((lap, i) => stopwatchLapRow(first, lap, i, i === list.length - 1)).map(x => `${x.label}|${x.text}`)
  r.check(equal(summaryOf('bloom', eh.laps), ['悶蒸時間|0:40', '第 1 段|注水 0:10　停水 0:18', '第 2 段|注水 0:12　滴漏 1:28']), `沖煮完成：${summaryOf('bloom', eh.laps).join('、')}`)
  r.check(equal(summaryOf('pour', eh.laps)[0], '第 1 段|注水 0:08　停水 0:32'), '四六法的第一列照舊寫注水與停水')
  const onlyHold = readStopwatch(endStopwatch(run([8]), at(96)), at(96)).laps
  const onlyPour = readStopwatch(endStopwatch(run([]), at(30)), at(30)).laps
  r.check(equal(summaryOf('bloom', onlyHold), ['悶蒸|注水 0:08　滴漏 1:28']) && equal(summaryOf('bloom', onlyPour), ['悶蒸|注水 0:30']),
    '只有悶蒸一段就結束：沒有下一段，照舊寫注水與滴漏')
  const pill = (first: 'bloom' | 'pour', switches: number[], now: number, ended = false) => {
    const state = ended ? endStopwatch(run(switches), at(now)) : run(switches)
    return stopwatchPillText(first, readStopwatch(state, at(now)), ended)
  }
  r.check(equal([pill('bloom', [], 8), pill('bloom', [8], 20), pill('bloom', [8, 40], 46), pill('bloom', [8, 40, 50], 62)], ['悶蒸 0:08', '悶蒸 0:20', '注水 0:06', '停水 0:12']),
    '收起後的膠囊：悶蒸期間寫「悶蒸 m:ss」，和畫面同一個秒數；之後照舊')
  r.check(equal([pill('pour', [8], 20), pill('bloom', [8, 40, 50], 62, true), pill('bloom', [8], 96, true), pill('bloom', [], 30, true)], ['停水 0:12', '滴漏 0:12', '滴漏 1:28', '注水 0:30']),
    '四六法、結束之後的膠囊照舊')

  r.section('填入紀錄')
  const laps = eh.laps // 注水 8 停水 32、注水 10 停水 18、注水 12 滴漏 88
  const fewer = stepsFromStopwatch([step('bloom', 40, '中心'), step('pour', 160)], laps)
  r.check(fewer.length === 3 && fewer[2]!.cumulativeWater === null && fewer[2]!.note === '', '表單的段比碼錶少：補上，新補的段水量留空')
  r.check(fewer[0]!.cumulativeWater === 40 && fewer[0]!.note === '中心' && fewer[1]!.cumulativeWater === 160, '同一個位置兩邊都有的段：累積水量與備註保留')
  r.check(equal(fewer.map(s => s.holdSeconds), [40, 18, null]) && equal(fewer.map(s => s.pourSeconds), [null, 10, 12]),
    '悶蒸是悶蒸時間（注水 8 ＋ 停水 32）、注水秒數 null；其他段停水時長、注水秒數用碼錶的；最後一段的停水時長是 null（滴漏不存）')
  const more = stepsFromStopwatch([step('bloom', 40), step('pour', 120), step('pour', 200), step('pour', 260), step('pour', 300)], laps)
  r.check(equal(more.map(s => s.cumulativeWater), [40, 120, 200, 260, 300]), '表單的段比碼錶多：多出來的段有水量，留著（2026-12-26）')
  r.check(equal(more.map(s => s.stepType), ['bloom', 'pour', 'pour', 'pour', 'pour']), '第一段沿用表單的類型，其他是一般段')
  const extras = stepsFromStopwatch([step('bloom', 40), step('pour', 120), step('pour', 200),
    { ...step('pour', null, '收尾'), holdSeconds: 9, pourSeconds: 9 }, { ...step('pour', null), holdSeconds: 9 }], laps)
  r.check(extras.length === 4 && extras[3]!.note === '收尾' && extras[3]!.holdSeconds === null && extras[3]!.pourSeconds === null,
    '多出來的段：只有備註也留著、時間清空；水量與備註都沒有的拿掉')
  r.check(equal(stepsFromStopwatch(more, laps), more) && equal(stepsFromStopwatch(extras, laps), extras), '填入兩次結果一樣')
  r.check(stepsFromStopwatch([step('pour', 50), step('pour', 120)], laps)[0]!.stepType === 'pour', '四六法：第一段沿用表單的 pour')
  r.check(stepsFromStopwatch([], laps)[0]!.stepType === 'bloom', '表單沒有段：第一段是悶蒸')
  const again = stepsFromStopwatch(fewer, ep.laps)
  r.check(again.length === 4 && equal(again.map(s => s.pourSeconds), [null, 10, 12, 12]) && again[0]!.holdSeconds === 40 && again[0]!.note === '中心',
    '再用一次碼錶：照同樣的規則覆蓋（秒數換新，水量與備註保留）')
  const single = stepsFromStopwatch([step('bloom', 40)], [{ pour: 30, hold: null }])
  r.check(single.length === 1 && single[0]!.holdSeconds === null && single[0]!.pourSeconds === null, '只有悶蒸一段：沒有下一段，悶蒸時間是 null（注水秒數一律不存）')
  const fourSixFill = stepsFromStopwatch([step('pour', 50), step('pour', 120)], laps)
  r.check(equal(fourSixFill.map(s => [s.holdSeconds, s.pourSeconds]), [[32, 8], [18, 10], [null, 12]]), '四六法：停水與注水照舊分開存')
  // 存進資料庫：最後一個存下來的段不存停水時長
  const rows = toStepRows(stepsFromStopwatch([step('bloom', 40), step('pour', 160), step('pour', 260)], laps))
  r.check(equal(rows.map(x => [x.hold_seconds, x.pour_seconds]), [[40, null], [18, 10], [null, 12]]), '存進資料庫：hold_seconds [40, 18, null]、pour_seconds [null, 10, 12]')

  r.section('暫存')
  r.check(stopwatchDraftKey('draft:brew:new') === 'draft:stopwatch:brew:new' && stopwatchDraftKey('draft:brew:copy:r2') === 'draft:stopwatch:brew:copy:r2',
    '碼錶的暫存 key 跟著表單的暫存，用 draft: 開頭（7 天清掉、登出清掉）')
  r.check(isStopwatchState(endHold) && isStopwatchState(JSON.parse(JSON.stringify(two))), '存進去再讀回來還是一份碼錶狀態')
  r.check(![null, {}, { startedAt: 'x', switches: [], endedAt: null }, { startedAt: 1, switches: ['a'], endedAt: null }, { startedAt: 1, switches: [] }].some(isStopwatchState),
    '壞掉的格式一律當作沒有')

  return r.finish()
}

