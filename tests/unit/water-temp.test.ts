// 水溫一位小數與使用水（2026-12-21，《01》§3.5，《02》§5、§7，《03》§4.1）。
//
//   1. 輸入框（utils/numberInput.ts）：最多三位整數、一位小數，多打的位數打不進去
//   2. 顯示（utils/waterTemp.ts）：整數不補 .0，有小數才一位；顯示水溫的地方都走它（結構檢查，含反例）
//   3. 使用水：存的時候去掉前後空白、空字串是 null；差異比較兩筆都有值而且不同才列；結算頁有值才有、佔滿兩欄

import * as brewSteps from '../../utils/brewSteps.ts'
// brewDiff 依賴 brewSteps 的函式，在應用程式裡由 Nuxt 自動匯入補上；測試裡自己補（同 brew-diff.test.ts）
Object.assign(globalThis, {
  secondsToClock: brewSteps.secondsToClock,
  toStepInputs: brewSteps.toStepInputs,
  toStepRows: brewSteps.toStepRows,
  withoutStir: brewSteps.withoutStir,
  hasStepTiming: brewSteps.hasStepTiming,
})
const { computeBrewDiff } = await import('../../utils/brewDiff.ts')
type DiffSubject = Parameters<typeof computeBrewDiff>[0]
import { cleanNumberInput, parseNumberInput } from '../../utils/numberInput.ts'
import { WATER_TEMP_DECIMALS, WATER_TEMP_INTEGER_DIGITS, waterTempLabel, waterTempText } from '../../utils/waterTemp.ts'
import { waterTypeForSave } from '../../utils/brew.ts'
import { summaryParams } from '../../utils/summary.ts'
import { cardParams } from '../../utils/brewCard.ts'
import { read, listFiles } from '../helpers/ui-source.mjs'
import { createReport } from '../helpers/report.mjs'

const TEMP = { decimals: WATER_TEMP_DECIMALS, maxIntegerDigits: WATER_TEMP_INTEGER_DIGITS }
/** 一個字一個字打進去（每打一個字清理一次），回傳框裡的字與存的值 */
function typeIn(keys: string, rule = TEMP) {
  let box = ''
  for (const key of keys) box = cleanNumberInput(box + key, rule)
  return { box, value: parseNumberInput(box) }
}

// ── 結構檢查：水溫接上「°」只能經過 waterTempLabel／waterTempText ──
/** 剝掉註解（// 到行尾、/* *\/、<!-- -->）。只給這一支檢查用：要找的是程式碼的寫法，不是介面文字 */
const stripComments = (source: string) => source
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
/** 直接把水溫的值接上「°」：`${brew.water_temp}°`、`${props.waterTemp} °C`、num(x.water_temp, ' °C')、water_temp + '°' */
const RAW_DEGREE = [
  /\$\{\s*(?:[\w?!]+\.)*(?:water_temp|waterTemp)\s*\}\s*°/,
  /(?:water_temp|waterTemp)\s*\)?\s*[,+]\s*['"`]\s*°/,
]
function rawDegreeLines(source: string): string[] {
  return stripComments(source).split('\n').filter(line => RAW_DEGREE.some(re => re.test(line))).map(line => line.trim())
}
const DISPLAY_FILES = [
  'components/BrewReadonlySections.vue', 'utils/summary.ts', 'utils/brewCard.ts', 'utils/beanCompare.ts', 'utils/brewDiff.ts',
]

const subject = (over: Partial<DiffSubject> = {}): DiffSubject => ({
  dose: 15, water_temp: 92, water_type: null, grind_setting: 22, total_time: 145,
  grinder_id: 'g1', dripper_id: 'd1', kettle_id: 'k1', brew_method_id: null,
  grinderName: 'C40', dripperName: 'V60', kettleName: 'Buono', methodName: null,
  steps: [],
  ...over,
})

export default function run() {
  const r = createReport('水溫一位小數與使用水')

  r.section('輸入框：一個字一個字打（最多三位整數、一位小數）')
  const cases: [string, string, number | null, string][] = [
    ['92.', '92.', 92, '「92.」還沒打完：框裡留著小數點，值是 92'],
    ['92.55', '92.5', 92.5, '「92.55」第二位小數打不進去：框裡是 92.5、存 92.5（不四捨五入成 92.6）'],
    ['.5', '.5', 0.5, '「.5」是 0.5（不擋，水溫的範圍不驗）'],
    ['100.0', '100.0', 100, '「100.0」是 100：三位整數可以，顯示成 100'],
    ['-1', '-1', -1, '「-1」照樣接受：除了三個必填，其他欄位不加驗證（CLAUDE.md 規則 7）'],
    ['1000', '100', 100, '第四位整數打不進去（numeric(4,1) 放不下 1000，擋在輸入框）'],
    ['92.5.3', '92.5', 92.5, '第二個小數點打不進去，後面的數字照小數的上限'],
    ['9a2', '92', 92, '數字以外的字打不進去'],
    ['.', '.', null, '只有小數點：還沒有值'],
    ['-', '-', null, '只有負號：還沒有值'],
  ]
  for (const [keys, box, value, message] of cases) {
    const result = typeIn(keys)
    r.check(result.box === box && result.value === value, `${message}（框「${result.box}」、值 ${result.value}）`)
  }

  r.section('輸入框：貼上一整串')
  r.check(cleanNumberInput('92.55', TEMP) === '92.5', '貼上「92.55」也只留「92.5」（截斷，和打字的結果相同）')
  r.check(cleanNumberInput(' 92.5 °C', TEMP) === '92.5', '貼上帶單位的「92.5 °C」：只留數字')
  r.check(cleanNumberInput('1234.56', TEMP) === '123.5', '貼上「1234.56」：整數三位、小數一位')
  r.check(cleanNumberInput('9-2', TEMP) === '92', '負號只留最前面的')

  r.section('輸入框：沒有位數上限的欄位維持原樣（反例：規則沒有套到別的欄位）')
  r.check(cleanNumberInput('15.25') === '15.25', '粉重沒有小數上限：15.25')
  r.check(cleanNumberInput('1500') === '1500', '粉重沒有整數上限')
  r.check(cleanNumberInput('92.5', { integer: true }) === '925', '整數欄位照舊只留數字（小數點拿掉）')

  r.section('顯示：整數不補 .0，有小數才一位')
  r.check(waterTempLabel(92) === '92 °C', `92 → 92 °C（${waterTempLabel(92)}）`)
  r.check(waterTempLabel(92.5) === '92.5 °C', `92.5 → 92.5 °C（${waterTempLabel(92.5)}）`)
  r.check(waterTempLabel('92.0') === '92 °C', 'numeric 讀回來是字串「92.0」也寫成 92 °C')
  r.check(waterTempLabel('92.5') === '92.5 °C', '字串「92.5」→ 92.5 °C')
  r.check(waterTempText(0.30000000000000004) === '0.3', '浮點尾數不會跑出來')
  r.check(waterTempText(-0) === '0', '-0 寫成 0')
  r.check(waterTempLabel(null) === null && waterTempText(undefined) === null && waterTempText('') === null, '沒填是 null（呼叫端決定不顯示或寫「—」）')

  r.section('顯示：每一個顯示水溫的地方')
  r.check(summaryParams({ dose: 15, water_temp: 92.5, grind_setting: null, total_time: null }, []).find(row => row.label === '水溫')?.value === '92.5 °C', '結算頁：92.5 °C')
  r.check(cardParams({ dose: 15, grindSetting: null, waterTemp: 92.5, totalTime: null, totalWater: null })[2]!.value === '92.5 °C', '紀錄卡片：92.5 °C')
  const tempDiff = computeBrewDiff(subject({ water_temp: 92.5 }), subject({ water_temp: 92 }))
  r.check(tempDiff.length === 1 && tempDiff[0]!.before === '92 °C' && tempDiff[0]!.after === '92.5 °C', `差異比較：92 °C → 92.5 °C（${tempDiff.map(d => `${d.before} → ${d.after}`).join()}）`)
  r.check(computeBrewDiff(subject({ water_temp: '92.0' as unknown as number }), subject({ water_temp: 92 })).length === 0,
    '92.0 和 92 是同一個水溫，不列差異')

  r.section('結構檢查：水溫接上「°」只能經過 waterTempLabel／waterTempText')
  const offenders = [...listFiles('components'), ...listFiles('pages'), ...listFiles('utils'), ...listFiles('composables')]
    .filter(path => path !== 'utils/waterTemp.ts')
    .flatMap(path => rawDegreeLines(read(path)).map(line => `${path}：${line}`))
  r.check(offenders.length === 0, offenders.length
    ? `水溫直接接上「°」，整數會變成「92.0 °C」或小數格式不一致。改用 waterTempLabel（「92 °C」）或 waterTempText（比較表的「92°」），《03》§4.1「水溫」：\n${offenders.join('\n')}`
    : '沒有直接接上「°」的寫法')
  for (const path of DISPLAY_FILES) {
    r.check(/waterTemp(Label|Text)\(/.test(read(path)), `${path} 用共用的格式函式`)
  }
  // 反例：舊的寫法要被抓到；註解裡的不算
  r.check(rawDegreeLines("const a = `${brew.water_temp}°`").length === 1, '反例：`${brew.water_temp}°` 會被抓到')
  r.check(rawDegreeLines("{ label: '水溫', value: props.waterTemp === null ? null : `${props.waterTemp} °C` },").length === 1, '反例：`${props.waterTemp} °C` 會被抓到')
  r.check(rawDegreeLines("push('water_temp', '水溫', num(before.water_temp, ' °C'), x)").length === 1, "反例：num(before.water_temp, ' °C') 會被抓到")
  r.check(rawDegreeLines('const a = brew.water_temp + \'°\'').length === 1, "反例：water_temp + '°' 會被抓到")
  r.check(rawDegreeLines('// 例如 `${brew.water_temp}°`').length === 0, '註解裡的不算')
  r.check(rawDegreeLines('`${waterTempText(brew.water_temp)}°`').length === 0, '經過 waterTempText 的不算')

  r.section('使用水：存的值')
  r.check(waterTypeForSave('  Volvic 富維克  ') === 'Volvic 富維克', '前後空白去掉')
  r.check(waterTypeForSave('') === null && waterTypeForSave('   ') === null, '空字串、只有空白存成 null')
  r.check(waterTypeForSave(null) === null && waterTypeForSave(undefined) === null, '舊的暫存沒有這一欄：null')

  r.section('使用水：差異比較（兩筆都有值而且不同才列）')
  const changed = computeBrewDiff(subject({ water_type: '第三波咖啡水' }), subject({ water_type: 'Volvic 富維克' }))
  r.check(changed.length === 1 && changed[0]!.field === 'water_type' && changed[0]!.label === '使用水'
    && changed[0]!.before === 'Volvic 富維克' && changed[0]!.after === '第三波咖啡水', '不同：列出「使用水 Volvic 富維克 → 第三波咖啡水」')
  r.check(computeBrewDiff(subject({ water_type: 'Volvic' }), subject({ water_type: null })).length === 0, '比較對象沒填：不列')
  r.check(computeBrewDiff(subject({ water_type: null }), subject({ water_type: 'Volvic' })).length === 0, '這一杯沒填：不列')
  r.check(computeBrewDiff(subject({ water_type: '  ' }), subject({ water_type: 'Volvic' })).length === 0, '只有空白算沒填')
  r.check(computeBrewDiff(subject({ water_type: 'Volvic ' }), subject({ water_type: 'Volvic' })).length === 0, '只差前後空白：相同，不列')
  const order = computeBrewDiff(subject({ dose: 16, water_temp: 90, water_type: 'B', grind_setting: 20 }), subject({ water_type: 'A' }))
  r.check(order.map(d => d.label).join('、') === '粉重、水溫、使用水、研磨刻度', `使用水緊接水溫：${order.map(d => d.label).join('、')}`)

  r.section('使用水：結算頁的沖煮參數')
  const withType = summaryParams({ dose: 15, water_temp: 92.5, water_type: ' Volvic 富維克 ', grind_setting: null, total_time: null }, [])
  r.check(withType.length === 7 && withType.at(-1)!.label === '使用水' && withType.at(-1)!.value === 'Volvic 富維克' && withType.at(-1)!.wide === true,
    '有值：最後多一列「使用水」，佔滿兩欄，前後空白去掉')
  r.check(withType.slice(0, 6).map(row => row.label).join() === '粉重,總水量,粉水比,水溫,刻度,時間', '原本的兩欄三列順序不動')
  r.check(summaryParams({ dose: 15, water_temp: null, water_type: null, grind_setting: null, total_time: null }, []).length === 6, '沒值：整列不出現（不是寫「—」）')
  r.check(summaryParams({ dose: 15, water_temp: null, water_type: '  ', grind_setting: null, total_time: null }, []).length === 6, '只有空白：也不出現')

  r.section('接線')
  const form = read('components/BrewForm.vue')
  r.check(/<NumberField[^>]*id="brew-temp"[^>]*:decimals="WATER_TEMP_DECIMALS"[^>]*:max-integer-digits="WATER_TEMP_INTEGER_DIGITS"/s.test(form)
    && !/\sinteger(?=[\s/>])/.test(form.match(/<NumberField[^>]*id="brew-temp"[^>]*>/s)?.[0] ?? ''),
  '表單的水溫：一位小數、三位整數，不再是 integer')
  const tempAt = form.indexOf('id="brew-temp"')
  const typeAt = form.indexOf('id="brew-water-type"')
  r.check(tempAt > 0 && typeAt > tempAt && /<FormRow label="使用水" for="brew-water-type">\s*<SheetText id="brew-water-type" v-model="values.water_type" :maxlength="WATER_TYPE_MAX_LENGTH" \/>/.test(form),
    '使用水在水溫下面一列：SheetText、提示字是預設的「選填」、有 maxlength')
  for (const page of ['pages/brews/new.vue', 'pages/brews/[id]/edit.vue']) {
    const source = read(page)
    r.check(/\.select\('[^']*\bwater_type\b/.test(source) && /water_type: \(\w+\.water_type as string \| null\) \?\? ''/.test(source)
      && /water_type: waterTypeForSave\(values\.water_type\)/.test(source), `${page}：讀出來帶進表單、存的時候經過 waterTypeForSave`)
  }
  r.check(/\bwater_type\b/.test(read('composables/useBrewComparison.ts').match(/COMPARE_SELECT = `[\s\S]*?`/)?.[0] ?? ''),
    '比較對象的查詢有 water_type（結算頁也用這一份）')
  r.check(/dose, water_temp, water_type,/.test(read('pages/brews/[id]/index.vue')) && /:water-type="brew\.water_type"/.test(read('pages/brews/[id]/index.vue')),
    '紀錄詳情：查詢有 water_type、傳給 BrewReadonlySections')
  r.check(!/water-type/.test(read('components/SharedBrewView.vue')), '分享頁不傳（分享函式沒有回傳這一欄，這一輪不顯示）')
  return r.finish()
}
