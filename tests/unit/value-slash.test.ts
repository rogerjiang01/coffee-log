// 畫面上的斜線：半形斜線，前後各一個 U+2009（2026-12-09，《04》「N / M 杯」、《03》§4.7、§4.16、§4.17）。
//
// 鎖住比較區的輸出格式：computeBrewDiff 串起來的值、diffValueChunks 切出來的段、BrewCompareSection 怎麼排這些段。
// 總覽的目標卡片與結算頁那一行也用同一個 VALUE_SLASH。
// 介面文字有沒有寫錯斜線（全形、沒有窄空格）由 tests/unit/glossary.test.mjs 擋，這裡管的是「對的寫法長什麼樣子」。

import * as brewSteps from '../../utils/brewSteps.ts'
import { createReport } from '../helpers/report.mjs'
import { read } from '../helpers/ui-source.mjs'

// brewDiff 依賴 brewSteps，在應用程式裡由 Nuxt 自動匯入補上；測試裡自己補（同 brew-diff.test.ts）
Object.assign(globalThis, {
  secondsToClock: brewSteps.secondsToClock,
  toStepInputs: brewSteps.toStepInputs,
  toStepRows: brewSteps.toStepRows,
  withoutStir: brewSteps.withoutStir,
  hasStepTiming: brewSteps.hasStepTiming,
})
const { computeBrewDiff, diffValueChunks } = await import('../../utils/brewDiff.ts')
const { VALUE_SLASH, THIN_SPACE } = await import('../../utils/valueSlash.ts')

const codes = (text: string) => [...text].map(ch => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')

/** 一串值的格式：值與值之間剛好是「U+2009 / U+2009」，沒有全形斜線、沒有其他空白 */
const LIST = /^[^\s/／]+(?: \/ [^\s/／]+)*$/u
const isSlashList = (text: string) => LIST.test(text)

type Subject = Parameters<typeof computeBrewDiff>[0]
const step = (i: number, hold: number | null, w: number) =>
  ({ step_index: i, hold_seconds: hold, cumulative_water: w, step_type: 'pour' as const, note: null })
const subject = (water: number[], hold: (number | null)[], total_time: number): Subject => ({
  dose: 15, water_temp: 92, grind_setting: 22, total_time,
  grinder_id: 'g1', dripper_id: 'd1', kettle_id: 'k1', brew_method_id: null,
  grinderName: null, dripperName: null, kettleName: null, methodName: null,
  steps: water.map((w, i) => step(i + 1, hold[i] ?? null, w)),
})

export default function run() {
  const r = createReport('畫面上的斜線')

  r.section('VALUE_SLASH 是半形斜線，前後各一個窄空格（U+2009）')
  r.check(VALUE_SLASH === ' / ', `VALUE_SLASH：${codes(VALUE_SLASH)}`)
  r.check(THIN_SPACE === ' ', `THIN_SPACE：${codes(THIN_SPACE)}`)

  r.section('格式檢查本身（反例）')
  r.check(isSlashList(`36${VALUE_SLASH}200${VALUE_SLASH}235`), '正例：36 / 200 / 235（窄空格）')
  r.check(isSlashList(`25${VALUE_SLASH}—${VALUE_SLASH}2`), '正例：中間的空值「—」')
  r.check(isSlashList('270'), '正例：只有一個值')
  for (const [bad, label] of [
    ['36／200／235', '全形斜線'], ['36/200/235', '沒有空格'], ['36 / 200 / 235', '一般空格'],
    ['36 / 200', '不斷行空格'], ['36 /200', '只有一邊'], ['36  / 200', '兩個窄空格'],
  ] as const) {
    r.check(!isSlashList(bad), `反例會被擋下：${label}（${bad}）`)
  }

  r.section('比較區的值（2026-12-09 截圖用的資料）')
  const before = subject([36, 200, 235, 270], [25, 4, 2, null], 105)
  const after = subject([37, 200, 255, 290], [31, 6, 3, null], 119)
  const diffs = computeBrewDiff(after, before)
  const water = diffs.find(d => d.field === 'step_water')
  const hold = diffs.find(d => d.field === 'step_time')
  r.check(water?.before === '36 / 200 / 235 / 270' && water.after === '37 / 200 / 255 / 290',
    `各段累積水量：${water?.before} → ${water?.after}`)
  r.check(hold?.before === '25 / 4 / 2' && hold.after === '31 / 6 / 3',
    `各段停水時長（最後一段沒有，不列）：${hold?.before} → ${hold?.after}`)
  const lists = diffs.filter(d => d.field === 'step_water' || d.field === 'step_time')
  r.check(lists.length === 2 && lists.every(d => isSlashList(d.before) && isSlashList(d.after)), '用同一個函式串起來的值都是這個格式')
  r.check(diffs.every(d => !/／/.test(d.before + d.after)), '沒有全形斜線')

  r.section('切成段：斷在斜線之後，窄空格不留在行尾')
  const chunks = diffValueChunks(water!.before)
  const expected = ['36 /', ' 200 /', ' 235 /', ' 270']
  r.check(chunks.length === expected.length && chunks.every((c, i) => c === expected[i]), `「36 /」「 200 /」「 235 /」「 270」：${JSON.stringify(chunks)}`)
  r.check(chunks.slice(1).every(c => !/^[ ]?\//.test(c)), '沒有一段以斜線開頭（所以沒有一行以斜線開頭）')
  r.check(chunks.every(c => !c.endsWith(THIN_SPACE)), '沒有一段以窄空格結尾（斷行時右緣對齊；2026-12-09 以前 320px 差 2px）')
  r.check(chunks.join('') === water!.before, '接回去是原本的值')

  r.section('BrewCompareSection 怎麼排')
  const section = read('components/BrewCompareSection.vue')
  const template = section.slice(section.indexOf('<template>'), section.indexOf('<style'))
  for (const side of ['before', 'after']) {
    const list = `diff.${side}Chunks`
    r.check(new RegExp(`<template v-for="\\(chunk, i\\) in ${list.replace('.', '\\.')}" :key="i"><wbr v-if="i"><span :class="\\{ 'whitespace-nowrap': ${list.replace('.', '\\.')}\\.length > 1 \\}">\\{\\{ chunk \\}\\}</span></template>`).test(template),
      `${side === 'before' ? '改之前' : '改之後'}：段與段之間 <wbr>；有好幾段時每一段不斷行（只有一段的器材名稱照常在空格處斷）`)
  }
  r.check(/beforeChunks: diffValueChunks\(diff\.before\), afterChunks: diffValueChunks\(diff\.after\)/.test(section), '兩個值都經過 diffValueChunks')
  r.check(/\.compare-group--list \{\s*text-wrap: balance;\s*\}/.test(section) && !/\.compare-group \{[^}]*text-wrap/.test(section)
    && /:class="\{ 'compare-group--list': diff\.beforeChunks\.length > 1 \}"/.test(template) && /:class="\{ 'compare-group--list': diff\.afterChunks\.length > 1 \}"/.test(template),
    '一串值才 text-wrap: balance（兩行的長度平均，不會剩一個數字獨佔一行）；器材、手法名稱不套（否則會有一行以「·」開頭）')
  r.check(/\.compare-value \{[^}]*word-break: keep-all;[^}]*overflow-wrap: anywhere;/.test(section), '整段 keep-all，一行都放不下時才 anywhere')

  r.section('總覽的目標卡片與結算頁也用 VALUE_SLASH')
  const goal = read('components/GoalWeekCard.vue')
  r.check(/const number = computed\(\(\) => `\$\{shown\.value\}\$\{VALUE_SLASH\}\$\{props\.goal\}`\)/.test(goal) && /\{\{ number \}\}/.test(goal), '總覽：「N / M」')
  r.check(/const SLASH_EM = 0\.61\b/.test(goal) && /digits \* 0\.59 \+ SLASH_EM/.test(goal), '總覽的字級公式：斜線連同窄空格算 0.61em（2026-12-09 量的；原本是全形的 1em）')
  const summary = read('pages/brews/[id]/summary.vue')
  r.check(/const count = `\$\{shown\}\$\{VALUE_SLASH\}\$\{r\.goal\}`/.test(summary)
    && /`本週 \$\{count\} 杯，達成目標`/.test(summary) && /`本週 \$\{count\} 杯`/.test(summary), '結算頁：「本週 N / M 杯」「本週 N / M 杯，達成目標」')

  return r.finish()
}
