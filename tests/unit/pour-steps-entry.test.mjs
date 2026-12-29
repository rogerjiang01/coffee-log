// 分段卡片的入口（2026-12-28，《02》§5、《03》§4.4）。
//
// 入口原本是卡片最下面一列：選了手法回來，卡片長出好幾段，入口往下移出畫面，會以為選了手法就不能改水量。
// 所以守住位置：在標題列裡、不在段落後面；唯讀的版本（紀錄詳情、分享頁）沒有入口。

import { readFileSync } from 'node:fs'
import { compileTemplate, parse } from 'vue/compiler-sfc'
import { createReport } from '../helpers/report.mjs'

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const attr = (node, name) => node.props.find(p => p.type === 6 && p.name === name)?.value?.content
const bound = (node, name) => node.props.find(p => p.type === 7 && p.name === 'bind' && p.arg?.content === name)?.exp?.content
const vIf = node => node.props.find(p => p.type === 7 && p.name === 'if')?.exp?.content

/** 每個元素，連同包著它的元素，照文件順序 */
function elements(source) {
  const out = []
  const walk = (node, parents) => {
    for (const child of node.children ?? []) {
      if (child.type !== 1) continue
      out.push({ node: child, parents })
      walk(child, [...parents, child])
    }
  }
  walk(parse(source).descriptor.template.ast, [])
  return out
}

/** 違反規定的地方 */
export function entryProblems(source) {
  const wrong = []
  const all = elements(source)
  const buttons = all.filter(({ node }) => node.tag === 'button')
  if (buttons.length !== 1) return [`按鈕有 ${buttons.length} 個（鍵盤要只有一個停留點）`]
  const { node, parents } = buttons[0]
  if (!parents.some(p => /\bsummary-title\b/.test(attr(p, 'class') ?? ''))) wrong.push('入口不在標題列裡')
  if (all.findIndex(e => e.node === node) > all.findIndex(e => e.node.tag === 'PourStepList')) wrong.push('入口在段落後面')
  if (vIf(node) !== '!readonly') wrong.push('唯讀的版本也有入口')
  if (bound(node, 'aria-label') !== "hasSteps ? '編輯分段' : '新增分段'") wrong.push('無障礙名稱不是完整的「新增分段／編輯分段」')
  if (node.children.map(c => c.loc.source).join('').trim() !== "{{ hasSteps ? '編輯' : '新增' }}") wrong.push('畫面上的字不是「新增／編輯」')
  return wrong
}

/** 照真的範本算繪成 HTML（子元件只留名字） */
async function render(source, ctx) {
  const { descriptor } = parse(source)
  const { code } = compileTemplate({ source: descriptor.template.content, filename: 'PourStepsSummary.vue', id: 'x', compilerOptions: { mode: 'module' } })
  const { createSSRApp } = await import('vue')
  const { renderToString } = await import('vue/server-renderer')
  const { render: fn } = await import(`data:text/javascript,${encodeURIComponent(code.replace(/from "vue"/g, `from "${import.meta.resolve('vue')}"`))}`)
  const app = createSSRApp({ render: fn, setup: () => ({ emit() {}, steps: [], showTimes: true, awaitingDose: false, readonly: false, methodName: null, ...ctx }) })
  app.component('NameText', { props: ['name'], template: '<span>{{ name }}</span>', render() { return this.name } })
  app.component('PourStepList', { render: () => '（段落）' })
  return renderToString(app)
}

export default async function run() {
  const r = createReport('分段卡片的入口在標題列')
  const source = read('components/PourStepsSummary.vue')

  r.section('位置與名稱')
  const problems = entryProblems(source)
  r.check(problems.length === 0, `在標題列裡、段落之前、唯讀沒有、名稱完整${problems.length ? `（不對：${problems.join('、')}）` : ''}`)
  r.check(/const hasSteps = computed\(\(\) => savedStepIndexes\(props\.steps\)\.length > 0\)/.test(source), '「新增／編輯」照 savedStepIndexes')

  r.section('算繪出來的樣子')
  const blank = await render(source, { hasSteps: false })
  r.check(/分段注水[\s\S]*<button[^>]*aria-label="新增分段"[^>]*>新增<\/button>/.test(blank) && !/summary-line/.test(blank), '沒有分段：「分段注水」與「新增」，只有一列、不畫線')
  const filled = await render(source, { hasSteps: true, methodName: '三段式' })
  r.check(/三段式[\s\S]*aria-label="編輯分段"[^>]*>編輯<\/button>[\s\S]*（段落）/.test(filled) && /summary-line/.test(filled), '有分段：手法名稱、「編輯」、段落，標題列底下有線')
  const waiting = await render(source, { hasSteps: false, awaitingDose: true, methodName: '三段式' })
  r.check(/>新增<\/button>[\s\S]*填入粉重後帶入分段/.test(waiting), '等粉重：說明在標題列下面')
  const readonly = await render(source, { hasSteps: true, readonly: true, methodName: '三段式' })
  r.check(/<dt/.test(readonly) && !/<button|編輯|新增|steps-summary/.test(readonly), '唯讀：沒有入口，整張不能點')

  r.section('整張卡片可以點、入口不縮')
  r.check(/\.steps-summary \{\s*position: relative;/.test(source) && /\.summary-open::after \{\s*position: absolute;\s*inset: 0;/.test(source), '入口的範圍蓋住整張卡片')
  r.check(/\.summary-open \{\s*flex-shrink: 0;[^}]*white-space: nowrap;/.test(source), '手法名稱很長時，入口不縮、不換行')

  r.section('卡片只剩標題一列時是膠囊形')
  const form = read('components/BrewForm.vue')
  r.check(/<FormCard :pill="!hasSteps && !awaitingDose">\s*<PourStepsSummary/.test(form)
    && /const hasSteps = computed\(\(\) => savedStepIndexes\(steps\.value\)\.length > 0\)/.test(form), '沒有分段、也沒有說明列才是膠囊形，條件和入口同一個')

  r.section('反例')
  const button = source.match(/ *<button[\s\S]*?<\/button>\n/)[0]
  const moved = source.replace(button, '').replace(/(<PourStepList[^>]*\/>\n\s*<\/component>\n)/, `$1${button}`)
  r.check(entryProblems(moved).includes('入口不在標題列裡') && entryProblems(moved).includes('入口在段落後面'), '搬回段落後面：抓得到')
  r.check(entryProblems(source.replace('v-if="!readonly"', '')).includes('唯讀的版本也有入口'), '唯讀也顯示：抓得到')
  r.check(entryProblems(source.replace(button, button + button)).length === 1, '多一個按鈕：抓得到')

  return r.finish()
}
