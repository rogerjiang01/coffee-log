// › 只出現在允許的地方（《03》§1、§4.16、§4.24，2026-12-01）。
//
// 整張可點的卡片不加 ›。例外是分組卡片裡的列（TwoLineRow）、總覽卡片的標題列（AppCard 的 arrow），
// 以及選擇欄位沒選值時提示字的右邊（SheetPill 的 empty，2026-12-20，《03》§4.1）。
// 列表的列與選擇欄位共用同一個 ChevronRightIcon，所以另外管「誰放了 ChevronRightIcon」。
//
// 兩層：
//   1. 畫 › 的檔案：看圖示路徑的**幾何形狀**（三個點、中間那個在最右邊），不比對路徑字串——
//      同一個 › 有很多種寫法（m9 18 6-6-6-6、M9 6l6 6-6 6、polyline），比對字串換一種寫法就漏掉
//   2. 放 ChevronRightIcon 的地方：只有 TwoLineRow、SheetPill 與設定頁的「隱私說明」（2026-12-24，《03》§4.25）
//   3. 用 arrow 這個 prop 的地方：看 prop，不看元件名稱。FormCard、BrewCard 這類根元素就是 AppCard 的元件，
//      傳 arrow 會一路落到 AppCard 上，只找 <AppCard arrow> 會漏掉
// ‹（BackButton）中間那個點在最左邊，不會被算進來。
// 看不到的：把 ‹ 或 ⌄ 用 CSS 轉過來當 ›、用 border 或背景圖畫的箭頭。

import { createReport } from '../helpers/report.mjs'
import { parseUi, stripCssComments, textUnits, ui, uiFiles } from '../helpers/ui-source.mjs'
import { mustCatch, mustPass, where } from '../helpers/rule.mjs'

/** 畫 › 的檔案。要新增先對照《03》§1 */
const DRAWN_IN = ['components/AppCard.vue', 'components/ChevronRightIcon.vue']

/** 放 ChevronRightIcon 的檔案（列表的列；選擇欄位沒選值時，2026-12-20；設定頁的「隱私說明」，2026-12-24）。要新增先對照《03》§1、§4.1、§4.25 */
const ICON_USED_IN = ['components/TwoLineRow.vue', 'components/SheetPill.vue', 'pages/settings.vue']

/** 放了 ChevronRightIcon 的元素 */
export function iconUses(parsed) {
  return parsed.elements
    .filter(el => el.tag === 'ChevronRightIcon' || el.tag === 'chevron-right-icon')
    .map(el => ({ file: parsed.path, line: el.line, text: parsed.path }))
}

/** 開 AppCard 的 arrow 的地方（總覽的卡片，《03》§4.16）。要新增先對照《03》§1。一行一處，用標題分辨同一個檔案裡的不同卡片 */
const ARROW_USED_IN = [
  'components/GoalWeekCard.vue 本週目標',
  'components/OverviewBeanCard.vue title', // 最近沖煮、本週最高分：標題由總覽傳進來
  'pages/index.vue 累計',
]

/** SVG 路徑 → 每一段的頂點。曲線只取端點 */
export function vertices(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) ?? []
  const argc = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }
  const paths = []
  let x = 0, y = 0, i = 0, cmd = ''
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]
    const lower = cmd.toLowerCase()
    if (!(lower in argc)) return []
    if (lower === 'z') continue
    const args = tokens.slice(i, i + argc[lower]).map(Number)
    if (args.length < argc[lower] || args.some(Number.isNaN)) return []
    i += argc[lower]
    const rel = cmd === lower
    if (lower === 'h') x = args[0] + (rel ? x : 0)
    else if (lower === 'v') y = args[0] + (rel ? y : 0)
    else {
      const [ax, ay] = args.slice(-2)
      x = ax + (rel ? x : 0)
      y = ay + (rel ? y : 0)
    }
    if (lower === 'm') { paths.push([[x, y]]); cmd = rel ? 'l' : 'L' }
    else paths.at(-1)?.push([x, y])
  }
  return paths
}

/** 三個點、上下走向一致、中間那個在最右邊、兩端大致對齊 */
export function isRightChevron(points) {
  if (points.length !== 3) return false
  const [[x0, y0], [x1, y1], [x2, y2]] = points
  const height = Math.abs(y2 - y0)
  return (y1 - y0) * (y2 - y1) > 0 && x1 > Math.max(x0, x2) && Math.abs(x0 - x2) <= height * 0.35
}

const polyline = value => (value.match(/-?\d*\.?\d+/g) ?? []).map(Number).reduce((out, n, i) => (i % 2 ? out.at(-1).push(n) : out.push([n]), out), [])
const GLYPH = /[›❯»▸▶►➔➜＞]|&rsaquo;/

export function drawnChevrons(parsed) {
  const hits = []
  const add = (unit, text) => hits.push({ file: parsed.path, line: unit.line, text })
  for (const unit of parsed.units) {
    if (unit.kind === 'style') {
      for (const m of stripCssComments(unit.text).matchAll(/content\s*:\s*([^;}]*)/g)) if (GLYPH.test(m[1]) || /\\0*203a\b/i.test(m[1])) add(unit, m[1])
      continue
    }
    // 屬性 d、寫在程式裡的路徑、v-html 的字串裡的 d="…"
    const paths = [unit.text, ...[...unit.text.matchAll(/\bd="([^"]*)"/g)].map(m => m[1])].filter(text => /^\s*m/i.test(text))
    if (paths.flatMap(vertices).some(isRightChevron)) add(unit, unit.text)
    if (unit.attr === 'points' && isRightChevron(polyline(unit.text))) add(unit, unit.text)
  }
  for (const unit of textUnits(parsed)) if (GLYPH.test(unit.text)) add(unit, unit.text.trim())
  return hits
}

/** 開了 arrow 的元素：「檔案 標題」。v-bind="物件" 裡的 arrow 也算 */
export function arrowUses(parsed) {
  return parsed.elements.flatMap((el) => {
    const on = el.props.some(prop => prop.name === 'arrow' || (prop.name === 'v-bind' && /\barrow\b/.test(prop.exp ?? '')))
    if (!on) return []
    const title = el.props.find(prop => prop.name === 'title')
    return [{ file: parsed.path, line: el.line, text: `${parsed.path} ${title ? title.value ?? title.exp : el.tag}` }]
  })
}

/** 用的地方和清單對不上的：多出來的、重複的、清單裡已經沒有的 */
export function arrowProblems(uses, allowed) {
  const left = [...allowed]
  const extra = uses.filter((use) => {
    const i = left.indexOf(use.text)
    if (i >= 0) left.splice(i, 1)
    return i < 0
  })
  return { extra, stale: left }
}

export default function run() {
  const r = createReport('› 只出現在允許的地方')
  const parsed = uiFiles().map(ui)

  r.section('現在的程式')
  const drawn = parsed.flatMap(drawnChevrons)
  const strays = drawn.filter(hit => !DRAWN_IN.includes(hit.file))
  r.check(strays.length === 0, strays.length
    ? `違反《03》§1：畫 › 的只有 ${DRAWN_IN.join('、')}。改法：整張可點的卡片不加 ›，分組卡片的列用 TwoLineRow。出現在 ${strays.map(where).join('、')}`
    : `畫 › 的只有 ${DRAWN_IN.join('、')}（《03》§1）`)
  for (const file of DRAWN_IN) {
    const count = drawn.filter(hit => hit.file === file).length
    r.check(count === 1, `${file}：一個 ›（找到 ${count} 個）`)
  }
  const icons = parsed.flatMap(iconUses)
  const strayIcons = icons.filter(hit => !ICON_USED_IN.includes(hit.file))
  r.check(strayIcons.length === 0, strayIcons.length
    ? `違反《03》§1、§4.1：ChevronRightIcon 只放在 ${ICON_USED_IN.join('、')}。改法：整張可點的卡片不加 ›，分組卡片的列用 TwoLineRow，選擇欄位用 SheetPill 的 empty。出現在 ${strayIcons.map(where).join('、')}`
    : `ChevronRightIcon 只放在 ${ICON_USED_IN.join('、')}（《03》§1、§4.1）`)
  for (const file of ICON_USED_IN) {
    const count = icons.filter(hit => hit.file === file).length
    r.check(count === 1, `${file}：放一個 ChevronRightIcon（找到 ${count} 個）`)
  }
  const { extra, stale } = arrowProblems(parsed.flatMap(arrowUses), ARROW_USED_IN)
  r.check(extra.length === 0, extra.length
    ? `違反《03》§1、§4.16：AppCard 的 arrow 只用在總覽的卡片。改法：拿掉 arrow；真的要新增，先對照《03》§1 再改清單。出現在 ${extra.map(where).join('、')}`
    : `AppCard 的 arrow 只用在總覽的卡片：${ARROW_USED_IN.join('、')}（《03》§1、§4.16）`)
  r.check(stale.length === 0, stale.length ? `清單裡有已經不用的：${stale.join('、')}` : '清單裡的每一處都還在用')

  r.section('反例與正例')
  const draw = template => drawnChevrons(parseUi('components/X.vue', `<template><div>${template}</div></template>`))
  mustCatch(r, draw('<svg><path d="m9 18 6-6-6-6" /></svg>'), '同一個 ›（Lucide 的路徑）')
  mustCatch(r, draw('<svg><path d="M9 6l6 6-6 6" /></svg>'), '換一種寫法的 ›')
  mustCatch(r, draw('<svg><path d="M8 4L16 12L8 20" /></svg>'), '絕對座標的 ›')
  mustCatch(r, draw('<svg><path d="M2 2h4M9 18l6-6-6-6" /></svg>'), '和別的線寫在同一個 path')
  mustCatch(r, draw('<svg><polyline points="9 18 15 12 9 6" /></svg>'), 'polyline 的 ›')
  mustCatch(r, draw('<svg><path :d="open ? \'m6 9 6 6 6-6\' : \'m9 18 6-6-6-6\'" /></svg>'), '綁定的路徑')
  mustCatch(r, draw('<span>查看紀錄 ›</span>'), '文字的 ›')
  mustCatch(r, draw('<span>查看紀錄 &rsaquo;</span>'), 'HTML 實體 &rsaquo;')
  mustCatch(r, drawnChevrons(parseUi('components/X.vue', '<template><p /></template><style>.a::after { content: "\\203a" }</style>')), 'CSS 的 content')
  mustPass(r, draw('<svg><path d="M15.5 4 7.5 12l8 8" /></svg>'), 'BackButton 的 ‹')
  mustPass(r, draw('<svg><path d="m6 9 6 6 6-6" /></svg><svg><path d="M20 6 9 17l-5-5" /></svg>'), '收合區的 ⌄、打勾')
  mustPass(r, draw('<!-- 右端 › --><p v-if="a > 1">舊值 → 新值</p>'), '註解、程式的大於、差異區的 →')
  const icon = (path, body) => iconUses(parseUi(path, `<template><div>${body}</div></template>`)).filter(hit => !ICON_USED_IN.includes(hit.file))
  mustCatch(r, icon('components/BrewCard.vue', '<ChevronRightIcon />'), '別的元件放 ChevronRightIcon')
  mustPass(r, icon('components/SheetPill.vue', '<ChevronRightIcon v-if="empty" />'), 'SheetPill 沒選值時的 ›')
  const uses = body => arrowProblems(arrowUses(parseUi('pages/index.vue', `<template><div>${body}</div></template>`)), ['pages/index.vue 累計']).extra
  mustCatch(r, uses('<AppCard title="累計" arrow /><AppCard title="本月" arrow />'), '總覽多一張卡片開 arrow')
  mustCatch(r, uses('<AppCard title="累計" arrow /><AppCard title="累計" :arrow="true" />'), '同一個標題開兩次')
  mustCatch(r, uses('<FormCard arrow />'), '經過 FormCard 落到 AppCard 的 arrow')
  mustCatch(r, uses('<AppCard title="累計" v-bind="{ arrow: true }" />').concat(uses('<AppCard v-bind="{ arrow: true }" />')), 'v-bind 物件裡的 arrow')
  mustPass(r, uses('<AppCard title="累計" arrow /><AppCard title="本月" />'), '清單裡的那一處，以及沒開 arrow 的卡片')
  r.check(arrowProblems([], ['pages/index.vue 累計']).stale.length === 1, '反例會被擋下：清單裡的用處已經不在')

  return r.finish()
}
