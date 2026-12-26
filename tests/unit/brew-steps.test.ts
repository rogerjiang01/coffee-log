// 分段注水的資料模型。
//
// **這是整個專案第一優先的不可回歸案例。** 填什麼存什麼：累積水量與
// 純停水秒數都原樣存、原樣讀，中間沒有換算層。最後一段不存停留
//（沒有下一注），沒記錄也是 null。
// 悶蒸例外（2026-12-25）：hold_seconds 是悶蒸時間（含注水），pour_seconds 一律 null；
// 舊的碼錶紀錄拆成兩欄，讀進來時加起來，只加一次。
//
// 舊版在這裡有一層「停留秒數 ↔ 累積時間點」的換算，測試最完整、規格寫得最細，
// 但它從一開始就在服務一個錯誤的欄位定義（停留含注水時間，兩位實機測試者
// 都填不出來）。換算層與它的測試一起移除了——不要因為「它有測試」加回來。

import {
  stepLabel,
  toStepRows, toStepInputs, incrementalWater, totalWater, brewRatioLabel,
  secondsToClock, clockToSeconds, initialSteps, waterOrderHints, hasStepTiming, withoutStir,
  isBloomStep, stepTimeLabel, toCopiedSteps, withBloomTime, savedStepIndexes, totalWaterByBrew,
} from '../../utils/brewSteps.ts'
import { createReport, equal } from '../helpers/report.mjs'

type Step = ReturnType<typeof initialSteps>[number]
const step = (t: Step['stepType'], w: number | null, s: number | null, n = '', p: number | null = null): Step =>
  ({ stepType: t, cumulativeWater: w, holdSeconds: s, pourSeconds: p, note: n })

export default function run() {
  const r = createReport('分段注水的單位轉換')

  r.section('存檔：填什麼存什麼')
  const ui = [step('bloom', 40, 45), step('pour', 160, 30), step('pour', 220, 30), step('pour', 290, 40)]
  const rows = toStepRows(ui)
  r.check(equal(rows.map(x => x.hold_seconds), [45, 30, 30, null]),
    `hold_seconds = ${JSON.stringify(rows.map(x => x.hold_seconds))}——使用者填的數字原樣進資料庫`)
  r.check(equal(rows.map(x => x.cumulative_water), [40, 160, 220, 290]), '累積水量同樣原樣存')
  r.check(equal(rows.map(x => x.step_index), [1, 2, 3, 4]), 'step_index 從 1 開始')
  r.check(rows[0]!.step_type === 'bloom' && rows[0]!.step_index === 1,
    '悶蒸就是 step_index=1、step_type=bloom 的一般段落，沒有獨立欄位')
  r.check(rows.at(-1)!.hold_seconds === null,
    '最後一段一律 null：沒有下一注就沒有停水，使用者填的 40 不存——那段時間由 total_time 表達')

  r.section('注水秒數（碼錶量的，2026-12-14）：原樣存、原樣讀，和停水時長分開')
  const timed = [step('pour', 40, 32, '', 8), step('pour', 160, 18, '', 10), step('pour', 260, 40, '', 12)]
  const timedRows = toStepRows(timed)
  r.check(equal(timedRows.map(x => x.pour_seconds), [8, 10, 12]), '每一段的注水秒數原樣存，最後一段也存（只有停水時長是最後一段不存）')
  r.check(equal(timedRows.map(x => x.hold_seconds), [32, 18, null]), '停水時長照舊：最後一段 null，沒有和注水秒數相加')
  r.check(equal(toStepInputs(timedRows).map(x => x.pourSeconds), [8, 10, 12]), '讀回來一致')
  r.check(equal(toStepRows(ui).map(x => x.pour_seconds), [null, null, null, null]), '沒用碼錶：null')
  r.check(equal(toStepInputs(rows.map(({ pour_seconds: _, ...rest }) => rest)).map(x => x.pourSeconds), [null, null, null, null]),
    '查詢沒選 pour_seconds（再沖一次）：讀成 null，不帶上一杯的注水秒數')
  r.check(toStepRows([{ stepType: 'bloom', cumulativeWater: 40, holdSeconds: null, note: '' } as unknown as Step])[0]!.pour_seconds === null,
    '碼錶之前的暫存沒有 pourSeconds：存成 null，不是 undefined')

  r.section('悶蒸只有一個時間（2026-12-25）')
  const legacy = [
    { step_index: 1, hold_seconds: 32, pour_seconds: 8, cumulative_water: 40, step_type: 'bloom' as const, note: '中心' },
    { step_index: 2, hold_seconds: 18, pour_seconds: 10, cumulative_water: 160, step_type: 'pour' as const, note: null },
    { step_index: 3, hold_seconds: null, pour_seconds: 12, cumulative_water: 260, step_type: 'pour' as const, note: null },
  ]
  const pairs = (list: Step[]) => list.map(x => [x.holdSeconds, x.pourSeconds])
  const read = toStepInputs(legacy)
  r.check(equal(pairs(read), [[40, null], [18, 10], [null, 12]]), `舊的碼錶紀錄：悶蒸 注水 8 ＋ 停水 32 讀成 40，其他段照舊分開：${JSON.stringify(pairs(read))}`)
  r.check(equal(pairs(toStepInputs(toStepRows(read))), pairs(read)) && equal(toStepRows(read).map(x => [x.hold_seconds, x.pour_seconds]), [[40, null], [18, 10], [null, 12]]),
    '編輯後存回去、再讀出來還是 40：只加一次')
  r.check(withBloomTime(read) === read, '加過的再過一次 withBloomTime 不動')
  r.check(equal(pairs(toStepInputs([{ ...legacy[0]!, hold_seconds: '32' as unknown as number, pour_seconds: '8' as unknown as number }, legacy[1]!]))[0], [40, null]), '讀回來是字串時照樣是相加（40），不是接起來（328）')
  r.check(equal(pairs(toStepInputs([{ ...legacy[0]!, hold_seconds: null }, legacy[1]!]))[0], [null, null]), '停水沒有記：悶蒸時間是沒記錄，不拿注水的 8 秒充當')
  r.check(equal(pairs(toStepInputs([{ ...legacy[0]!, hold_seconds: 30, pour_seconds: null }, legacy[1]!]))[0], [30, null]), '手動填的悶蒸（沒有注水秒數）原樣讀')
  const fourSix = legacy.map(row => ({ ...row, step_type: 'pour' as const }))
  r.check(equal(pairs(toStepInputs(fourSix)), [[32, 8], [18, 10], [null, 12]]), '四六法（第一段不是悶蒸）：不加，照舊分開')
  r.check(equal(pairs(toCopiedSteps(legacy)), [[40, null], [18, null], [null, null]]), '再沖一次：悶蒸帶 40，其他段帶停水時長；注水秒數都不帶')
  r.check(equal(pairs(toCopiedSteps(fourSix)), [[32, null], [18, null], [null, null]]), '再沖一次四六法：停水時長照舊是 32，不含注水')
  r.check(toCopiedSteps(legacy)[0]!.note === '中心', '再沖一次：備註照帶')
  const stirred = toStepInputs([legacy[0]!, { step_index: 2, hold_seconds: 5, pour_seconds: null, cumulative_water: 40, step_type: 'stir', note: null }, { ...legacy[1]!, step_index: 3 }])
  r.check(withoutStir(stirred)[0]!.holdSeconds === 45, '悶蒸後面有舊的攪拌段：攪拌的停水照舊併進悶蒸時間（40 ＋ 5）')
  r.check(isBloomStep(read, 0) && !isBloomStep(read, 1) && !isBloomStep(toStepInputs(fourSix), 0), '只有第一段、而且是 bloom 才算')
  r.check(equal([0, 1].map(i => stepTimeLabel(read, i)), ['悶蒸時間', '停水時長']) && stepTimeLabel(toStepInputs(fourSix), 0) === '停水時長', '欄位名稱：悶蒸時間、停水時長；四六法第一段是停水時長')

  r.section('讀取：欄位一對一')
  const back = toStepInputs(rows)
  r.check(equal(back.map(x => x.holdSeconds), [45, 30, 30, null]),
    `讀回來的停留秒數 = ${JSON.stringify(back.map(x => x.holdSeconds))}`)
  r.check(equal(back.map(x => x.cumulativeWater), [40, 160, 220, 290]), '累積水量原樣還原')
  r.check(equal(toStepRows(back), rows), '介面→資料庫→介面→資料庫，結果一致')
  r.check(toStepInputs.length === 1,
    'toStepInputs 只吃分段列——不再需要 total_time，最後一段不從沖煮時間反推')

  r.section('未填完的列')
  const partial = toStepRows([step('bloom', 40, 45), step('pour', null, 30), step('pour', 200, 20)])
  r.check(equal(partial.map(x => [x.cumulative_water, x.hold_seconds]), [[40, 45], [null, 30], [200, null]]), '沒填水量、有時間的段照樣存，水量是 null（2026-12-26）')
  r.check(equal(toStepRows([step('bloom', 40, null), step('pour', null, null), step('pour', 200, null)]).map(x => [x.step_index, x.cumulative_water]), [[1, 40], [2, 200]]),
    '四個都空的段不存，step_index 重新編號不跳號')
  r.check(equal(savedStepIndexes([step('bloom', 40, null), step('pour', null, null, '  '), step('pour', null, null, '繞圈'), step('pour', null, null, '', 9), step('pour', null, 5), step('pour', 200, null)]), [0, 2, 3, 4, 5]),
    '備註、注水秒數、時間有任何一個就存；備註只有空白不算')
  const bloomOnlyTime = toStepRows([step('bloom', null, 40), step('pour', null, null)])
  r.check(equal(bloomOnlyTime.map(x => [x.hold_seconds, x.cumulative_water]), [[40, null], [null, null]]), '只填悶蒸時間、其他都空著：悶蒸時間有存到（後面空的那一段留著）')
  r.check(equal(toStepRows(toStepInputs(bloomOnlyTime)), bloomOnlyTime), '讀回來再存一次，結果一樣')
  r.check(equal(savedStepIndexes([step('bloom', 40, 30), step('pour', null, null), step('pour', null, null)]), [0, 1]), '前一段有時間：後面空的段只留一段')
  r.check(equal(savedStepIndexes([step('bloom', 40, null), step('pour', null, 30)]), [0]), '最後一段殘留的停水時長不算內容（畫面上沒有那一格）')
  r.check(toStepRows(initialSteps()).length === 0, '什麼都沒填的預設兩段：不存')

  r.section('只有時間沒有水量（碼錶填入、沒填水量，2026-12-26）')
  const timeOnly = [step('bloom', null, 40), step('pour', null, 18, '', 10), step('pour', null, null, '', 12)]
  const timeRows = toStepRows(timeOnly)
  r.check(equal(timeRows.map(x => [x.cumulative_water, x.hold_seconds, x.pour_seconds]), [[null, 40, null], [null, 18, 10], [null, null, 12]]), '存：三段都在，水量是 null 不是 0')
  r.check(equal(toStepInputs(timeRows), timeOnly) && equal(toStepRows(toStepInputs(timeRows)), timeRows), '讀回編輯表單、再存一次：一樣')
  const copied = toCopiedSteps(timeRows)
  r.check(equal(copied.map(x => [x.cumulativeWater, x.holdSeconds, x.pourSeconds]), [[null, 40, null], [null, 18, null], [null, null, null]]), '再沖一次：時間帶過去，注水秒數不帶')
  r.check(equal(toStepRows(copied).map(x => x.hold_seconds), [40, 18, null]), '再沖一次直接存：第 1 段的 18 還在（最後空的那一段留著）')
  r.check(totalWater(timeOnly) === null && brewRatioLabel(totalWater(timeOnly), 18) === null, '沒有總水量、沒有粉水比，不是 0')
  r.check(equal(incrementalWater(timeOnly), [null, null, null]), '沒有增量')
  r.check(equal(incrementalWater([step('bloom', null, 40), step('pour', 160, 20), step('pour', 240, null)]), [null, null, 80]), '前一段沒填水量：這一段算不出增量，再下一段照常')
  r.check(totalWater([step('bloom', 40, null), step('pour', 270, null), step('pour', null, null)]) === 270, '總水量看最後一個有填的水量')
  r.check(totalWater([step('bloom', 40, null), step('pour', 270, null), step('pour', 200, null)]) === 200, '最後一個有填的水量比較少：照最後一個，不取最大值')
  const row = (brew_id: string, step_index: number, cumulative_water: number | null, step_type: Step['stepType'] = 'pour') => ({ brew_id, step_index, step_type, cumulative_water })
  const byBrew = totalWaterByBrew([row('a', 3, null), row('a', 2, '270' as unknown as number), row('a', 1, 36), row('b', 1, null), row('b', 2, null), row('c', 1, 160), row('c', 2, 100, 'stir')])
  r.check(equal([...byBrew], [['a', 270], ['c', 160]]), '列表與比較表：每一筆的總水量；全部空著的不在裡面（不是 0），舊的攪拌段不影響')
  r.check(toStepRows([]).length === 0, '完全沒有分段時回空陣列')
  r.check(equal(toStepRows([step('bloom', 40, null), step('pour', 160, null)]).map(x => x.hold_seconds), [null, null]),
    '沒填停留就是 null——不再當 0 累加，「沒記錄」與「停 0 秒」不共用同一個值')

  r.section('段落備註與攪拌標記')
  const noteRows = toStepRows([step('bloom', 40, 45, '  中心細水  '), step('stir', 160, 30), step('pour', 290, 40)])
  r.check(noteRows[0]!.note === '中心細水', '備註存進 note，前後空白已去掉')
  r.check(noteRows[1]!.note === null, '沒填備註存 null，不是空字串')
  r.check(noteRows[1]!.step_type === 'stir', '攪拌標記寫入 step_type')
  const noteBack = toStepInputs(noteRows)
  r.check(noteBack[1]!.note === '', 'null 還原成空字串，介面不會顯示 null')
  r.check(equal(toStepRows(noteBack), noteRows), '含備註與攪拌時來回轉換仍守恆')

  r.section('舊紀錄的攪拌段：併進相鄰的段（withoutStir）')
  const flat4 = (rows: Step[]) => withoutStir(rows).map(x => [x.stepType, x.cumulativeWater, x.holdSeconds, x.note])
  r.check(equal(flat4([step('bloom', 40, 30, '中心'), step('stir', 40, 10), step('pour', 160, 20)]),
    [['bloom', 40, 40, '中心，攪拌'], ['pour', 160, 20, '']]), '併進前一段：停水時長相加、備註後面補上「攪拌」，不留「+0 g」的那一段')
  r.check(incrementalWater(withoutStir([step('bloom', 40, 30), step('stir', 40, 10), step('pour', 160, null)])).every(d => d !== 0), '併完之後沒有增量 0 的段')
  r.check(equal(flat4([step('bloom', 40, 30), step('stir', 40, 10, '輕輕轉兩圈'), step('pour', 160, null)])[0], ['bloom', 40, 40, '攪拌，輕輕轉兩圈']),
    '攪拌段自己的備註接在「攪拌」後面')
  r.check(equal(flat4([step('stir', 0, 10, '先攪'), step('pour', 160, 20, '繞圈'), step('pour', 240, null)]),
    [['pour', 160, 30, '攪拌，先攪，繞圈'], ['pour', 240, null, '']]), '攪拌段是第一段：併進下一段，備註前面補上「攪拌」，停水時長加到下一段')
  r.check(equal(flat4([step('bloom', 40, 30), step('stir', 40, 10), step('stir', 40, 5), step('pour', 160, null)])[0], ['bloom', 40, 45, '攪拌']),
    '連續的攪拌段：都併進同一段，「攪拌」只寫一次')
  const tail = withoutStir([step('bloom', 40, 30), step('pour', 160, 20), step('stir', 160, null)])
  r.check(tail.length === 2 && tail[1]!.note === '攪拌' && toStepRows(tail)[1]!.hold_seconds === null, '攪拌段是最後一段：併進前一段，前一段變成最後一段、不存停水時長')
  r.check(equal(flat4([step('bloom', 40, null), step('stir', 40, null), step('pour', 160, null)])[0], ['bloom', 40, null, '攪拌']),
    '兩邊都沒記停水時長：還是 null，不會變成 0 秒')
  r.check(equal(flat4([step('bloom', 40, null), step('stir', 40, 10), step('pour', 160, null)])[0], ['bloom', 40, 10, '攪拌']), '只有一邊有記：用有記的那個')
  r.check(equal(flat4([step('bloom', 40, 30), step('stir', 100, 10), step('pour', 160, null)]),
    [['bloom', 40, 30, ''], ['pour', 100, 10, '攪拌'], ['pour', 160, null, '']]), '攪拌段的累積水量比前一段多（其實注了水）：留成一般段，不併掉水量')
  r.check(equal(flat4([step('bloom', 40, 30), step('stir', 20, 10), step('pour', 160, null)]), [['bloom', 40, 40, '攪拌'], ['pour', 160, null, '']]),
    '攪拌段的累積水量比前一段少：照樣併進前一段')
  r.check(equal(flat4([step('stir', null, null)]), [['pour', null, null, '攪拌']]) && equal(flat4([step('stir', 40, 10)]), [['pour', 40, 10, '攪拌']]),
    '整組只有攪拌段：留一段一般段')
  const plain = [step('bloom', 40, 45), step('pour', 160, null)]
  r.check(withoutStir(plain) === plain, '沒有攪拌段時原樣回傳（不產生新的陣列，表單不會以為內容變了）')
  r.check(withoutStir([step('bloom', 40, 30), step('stir', 40, 10), step('pour', 160, null)]).every(x => x.stepType !== 'stir'), '轉換之後不再有 stir')

  r.section('段落標題')
  const withBloom = [step('bloom', 40, 45), step('pour', 160, 30), step('stir', 160, 10)]
  r.check(equal(withBloom.map((_, i) => stepLabel(withBloom, i)), ['悶蒸', '第 1 段', '第 2 段']),
    '有悶蒸時：悶蒸、第 1 段、第 2 段')
  // 四六法的第一注不是悶蒸，用陣列索引當段號會出現「第 0 段」
  const noBloom = [step('pour', 50, 38), step('pour', 120, 33)]
  r.check(equal(noBloom.map((_, i) => stepLabel(noBloom, i)), ['第 1 段', '第 2 段']),
    '沒有悶蒸時從第 1 段數起，不會出現第 0 段')

  r.section('累積水量遞減的提示')
  const ok = [step('bloom', 40, 45), step('pour', 160, 30), step('pour', 290, 0)]
  r.check(waterOrderHints(ok).every(h => h === null), '遞增時完全沒有提示')
  const down = [step('bloom', 200, 45), step('pour', 100, 30)]
  const downHints = waterOrderHints(down)
  r.check(downHints[0] === null && downHints[1] !== null, '第二段從 200 掉到 100，只有第二段被標記')
  r.check(downHints[1] === '填寫磅秤顯示的累積水量', `提示講該填什麼，不說使用者填錯：${downHints[1]}`)
  const flat = [step('pour', 160, 30), step('pour', 160, 30)]
  r.check(waterOrderHints(flat).every(h => h === null), '相等不提示')
  const stir = [step('pour', 160, 30), step('stir', 160, 10), step('pour', 240, 0)]
  r.check(waterOrderHints(stir).every(h => h === null), '攪拌段的水量與前一段相同是合法的')
  const stirLower = [step('pour', 160, 30), step('stir', 100, 10), step('pour', 240, 0)]
  const stirHints = waterOrderHints(stirLower)
  r.check(stirHints[1] === null, '攪拌段本身不參與比對，不會被標記')
  r.check(stirHints[2] === null, '攪拌段不更新基準，後面的 240 仍與 160 比對而非 100')
  const sparse = [step('pour', 200, 30), step('pour', null, 30), step('pour', 100, 0)]
  const sparseHints = waterOrderHints(sparse)
  r.check(sparseHints[1] === null, '沒填水量的段落不提示')
  r.check(sparseHints[2] !== null, '跳過空白段後仍與前一個有值的段比對')
  r.check(waterOrderHints([]).length === 0, '空清單回空陣列')

  r.section('衍生值')
  r.check(equal(incrementalWater(ui), [40, 120, 60, 70]), '每段增量水量，第一段即其本身')
  r.check(totalWater(ui) === 290, '總水量 = 最後一段的累積水量')
  r.check(totalWater([]) === null, '沒有分段時總水量是 null')
  r.check(brewRatioLabel(290, 20) === '1:14.5', '粉水比 290/20')
  r.check(brewRatioLabel(225, 15) === '1:15.0', '粉水比 225/15')
  r.check(brewRatioLabel(290, null) === null, '沒填粉重就不顯示粉水比')
  r.check(brewRatioLabel(290, 0) === null, '粉重為 0 時不顯示，不會除以零')

  r.section('分:秒')
  r.check(secondsToClock(150) === '2:30', '150 秒 → 2:30')
  r.check(secondsToClock(65) === '1:05', '65 秒 → 1:05（補零）')
  r.check(secondsToClock(null) === '', '沒填就是空字串')
  r.check(clockToSeconds('2:30') === 150, '2:30 → 150')
  r.check(clockToSeconds('150') === 150, '只打數字當秒數')
  r.check(clockToSeconds('') === null, '空字串 → null')
  r.check(clockToSeconds('abc') === null, '亂打 → null')
  r.check(clockToSeconds('2:75') === null, '秒數超過 59 視為無效')
  const decomposed = [Math.floor(145 / 60), 145 % 60]
  r.check(equal(decomposed, [2, 25]) && decomposed[0]! * 60 + decomposed[1]! === 145,
    '分:秒輸入框的拆解與組合守恆（145 ↔ 2 分 25 秒）')

  r.section('有沒有記錄分段時間（hasStepTiming）')
  // hold_seconds 可為 NULL，「沒記錄」直接由資料表達，不必再看「是不是全為 0」
  const untimed = toStepRows([step('bloom', 40, null), step('pour', 160, null), step('pour', 250, null)])
  r.check(equal(untimed.map(x => x.hold_seconds), [null, null, null]) && !hasStepTiming(untimed),
    '全部是 null：沒有記錄分段時間')
  r.check(toStepInputs(untimed).every(x => x.holdSeconds === null),
    '讀回來也全是空的，不會冒出「停 0 秒」，最後一段也不會冒出「停 180 秒」')
  r.check(equal(toStepRows(toStepInputs(untimed)).map(x => x.hold_seconds), [null, null, null]),
    '沒記錄的紀錄經過編輯頁再存回去，仍然全是 null，資料不變')
  r.check(hasStepTiming(rows), '有任何一段填了就是有記錄')
  const zeroHold = toStepRows([step('bloom', 40, 0), step('pour', 160, 30), step('pour', 250, null)])
  r.check(zeroHold[0]!.hold_seconds === 0 && hasStepTiming(zeroHold),
    '停 0 秒是真的 0，與「沒記錄」不再共用同一個值——這正是改成可空要解決的事')
  const single = toStepRows([step('bloom', 40, 45)])
  r.check(equal(single.map(x => x.hold_seconds), [null]) && !hasStepTiming(single),
    '只有一段：它就是最後一段，沒有下一注可以停，判為沒記錄')
  r.check(!hasStepTiming([]), '沒有分段：沒記錄')

  r.section('開關關閉時編輯既有紀錄，時間要保留')
  // 最容易出錯的地方。開關關閉時表單不顯示時間欄位，但 holdSeconds 仍在表單狀態裡，
  // 儲存時照樣寫回去。關閉時使用者改得到的只有水量、備註、段數——逐一模擬
  const loadedForEdit = toStepInputs(rows)
  const waterOnly = loadedForEdit.map((x, i) => (i === 2 ? { ...x, cumulativeWater: 230 } : x))
  r.check(equal(toStepRows(waterOnly).map(x => x.hold_seconds), [45, 30, 30, null]),
    '只改水量：停留秒數原封不動')
  const notedOnly = loadedForEdit.map((x, i) => (i === 1 ? { ...x, note: '繞圈' } : x))
  r.check(equal(toStepRows(notedOnly).map(x => x.hold_seconds), [45, 30, 30, null]),
    '只改備註：停留秒數原封不動')
  const appended = [...loadedForEdit, step('pour', 330, null)]
  r.check(equal(toStepRows(appended).map(x => x.hold_seconds), [45, 30, 30, null, null]),
    '在最後加一段：原本三個有值的停留原封不動，新的最後一段是 null')
  const templateTimed = toStepRows([step('bloom', 40, 45), step('pour', 150, 30), step('pour', 250, 40)])
  r.check(hasStepTiming(templateTimed) && equal(templateTimed.map(x => x.hold_seconds), [45, 30, null]),
    '手法模板帶入的時間在欄位隱藏時照樣寫進 hold_seconds——之後打開開關，時間是完整的')

  r.section('預設分段')
  const init = initialSteps()
  r.check(init.length === 2 && init[0]!.stepType === 'bloom' && init[1]!.stepType === 'pour',
    '預設一段悶蒸加一段注水')

  return r.finish()
}
