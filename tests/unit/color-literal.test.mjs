// 色碼只能出現在 assets/css/tokens.css（《03》§2，2026-12-01）。元件一律用 token。
//
// 掃 template 的屬性、程式裡的字串、<style> 與 main.css。#hex、rgb() 這一類函式、具名顏色（black、white…）、
// Tailwind 的固定色（bg-white、text-red-500）。註解、slot 的 #名稱、id 連結不算。public/ 的 SVG 不在範圍內。
// transparent、currentColor、inherit 不是色碼；color-mix() 裡面用 token 的不算，裡面寫色碼的照樣抓得到。

import { createReport } from '../helpers/report.mjs'
import { parseUi, show, stripCssComments, ui, uiFiles } from '../helpers/ui-source.mjs'
import { checkExceptionGuard, checkRule, mustCatch, mustPass } from '../helpers/rule.mjs'

const HEX = /(?<![\w&/-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i
const FUNC = /(?<![\w-])(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\(/i
const NAMES = 'black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|silver|gold|maroon|navy|teal|olive|lime|aqua|cyan|magenta|fuchsia|beige|ivory|tan|coral'
const NAMED = new RegExp(`(?<![\\w-])(?:${NAMES})(?![\\w-])`, 'i')
const TAILWIND = /(?<![\w-])(?:bg|text|border|ring|fill|stroke|outline|decoration|shadow|from|via|to|accent|caret|divide|placeholder)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w-])/
/** 整串就是一個顏色名稱的才算：程式裡的字串「black」可能是別的意思，顏色屬性的值才是顏色 */
const COLOR_ATTR = /^(?:fill|stroke|color|background|stop-color|flood-color|theme-color|style|class)$/

const EXCEPTIONS = [
  {
    file: 'components/BrewHero.vue', match: /^(?:-webkit-)?mask-image:/, count: 2, date: '2026-12-01', spec: '《03》§4.17 照片框的下緣淡出',
    reason: '照片下緣的遮罩只看透明度，寫什麼顏色畫面都一樣；換成 token 反而讓遮罩跟著配色走，token 帶透明度時遮罩就壞了',
  },
]

/** 一段 CSS → 有色碼的宣告 */
function cssHits(file, css, line) {
  const clean = stripCssComments(css)
  return [...clean.matchAll(/([\w-]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g)]
    .filter(([, , value]) => HEX.test(value) || FUNC.test(value) || NAMED.test(value.replace(/var\([^)]*\)/g, '').replace(/(["']).*?\1/g, '')))
    .map(m => ({ file, line: line + clean.slice(0, m.index).split('\n').length - 1, text: `${m[1]}: ${m[2]}`.replace(/\s+/g, ' ') }))
}

export function colorHits(parsed) {
  const hits = []
  for (const unit of parsed.units) {
    if (unit.kind === 'style') hits.push(...cssHits(parsed.path, unit.text, unit.line))
    else {
      const bad = FUNC.test(unit.text) || TAILWIND.test(unit.text)
        || (HEX.test(unit.text) && !['href', 'to', 'id', 'for'].includes(unit.attr) && unit.kind !== 'text')
        || (COLOR_ATTR.test(unit.attr ?? '') && unit.attr !== 'class' && (new RegExp(`^(?:${NAMES})$`, 'i').test(unit.text.trim()) || (unit.attr === 'style' && cssHits(parsed.path, unit.text, 1).length > 0)))
      if (bad && unit.kind !== 'text') hits.push({ file: parsed.path, line: unit.line, text: unit.text, show: show(unit.text) })
    }
  }
  return hits
}

export default function run() {
  const r = createReport('色碼只能出現在 tokens.css')

  r.section('現在的程式')
  const files = [...uiFiles(['components', 'pages', 'composables', 'utils', 'plugins']), 'assets/css/main.css']
  r.check(files.length > 100, `掃了 ${files.length} 個檔案`)
  checkRule(r, {
    rule: '色碼只能出現在 assets/css/tokens.css',
    spec: '《03》§2',
    fix: '用語意 token（var(--…)）；沒有合適的就先在 tokens.css 加一個，並寫進《03》§2',
    hits: files.flatMap(path => colorHits(ui(path))),
    exceptions: EXCEPTIONS,
  })

  r.section('反例與正例')
  const vue = (template, style = '') => colorHits(parseUi('components/X.vue', `<template><div>${template}</div></template>${style ? `<style scoped>${style}</style>` : ''}`))
  mustCatch(r, vue('<p :style="{ color: \'#516e41\' }" />'), '綁定的 style：#hex')
  mustCatch(r, vue('<p style="color: #fff" />'), '靜態的 style：#hex')
  mustCatch(r, vue('<p style="color: white" />'), '靜態的 style：具名顏色')
  mustCatch(r, vue('<p class="bg-[#fff]" />'), 'Tailwind 的任意值')
  mustCatch(r, vue('<p class="bg-white" />'), 'Tailwind 的固定色 bg-white')
  mustCatch(r, vue('<p :class="on ? \'text-red-500\' : \'\'" />'), 'Tailwind 的固定色 text-red-500')
  mustCatch(r, vue('<cropper-shade theme-color="rgba(0, 0, 0, 0.55)" />'), '第三方元件的屬性：rgba()')
  mustCatch(r, vue('<svg fill="black" />'), 'SVG 的 fill：具名顏色')
  for (const value of ['#abc', '#aabbccdd', 'rgb(0 0 0 / 0.5)', 'hsl(0 0% 0%)', 'oklch(0.5 0.1 120)', 'white', 'color-mix(in srgb, var(--text) 50%, #fff)']) {
    mustCatch(r, vue('<p />', `.a { color: ${value}; }`), `<style>：${value}`)
  }
  mustCatch(r, colorHits(parseUi('assets/css/main.css', 'body {\n  background: #fff\n}')), 'main.css（最後一個宣告沒有分號）')
  mustCatch(r, colorHits(parseUi('utils/x.ts', 'export const c = `rgb(${n} 0 0)`')), '程式裡的樣板字串')
  mustPass(r, vue('<template #default><a href="#abc">第 1 支</a></template><p v-slot:end>&#12354;</p>'), 'slot 的 #名稱、id 連結、HTML 實體')
  mustPass(r, vue('<p :style="{ color: \'var(--text)\' }" class="text-muted" />', '/* 原本是 #fff、rgb(0 0 0) */\n.a { color: var(--white); background: transparent; border-color: currentColor; white-space: nowrap; background: color-mix(in srgb, var(--text) 50%, transparent) }'), 'token、註解、transparent、white-space')
  mustPass(r, colorHits(parseUi('utils/x.ts', '// #fff\nexport const isHash = (s: string) => /^#[0-9a-f]{6}$/.test(s)')), '註解、正規式')
  checkExceptionGuard(r, { ...EXCEPTIONS[0], sample: 'mask-image: linear-gradient(black, transparent)' })

  return r.finish()
}
