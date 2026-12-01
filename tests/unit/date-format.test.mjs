// 畫面上的日期一律經過 utils/formDate.ts（2026-12-01；《03》§4.1、§4.21、《04》「沖煮日期」各自規定了格式）。
//
// 擋的是「把日期的某一部分變成文字」，不擋日期計算。從取值的地方（getMonth 這一類）往外看它被用在哪裡：
//   計算，不擋：new Date(…)／Date.UTC(…) 的參數、set… 的參數、比較、純數字的運算與回傳
//   組字串，擋：在樣板字串裡、用 + 接字串、String()／.padStart()／.toString()／.join()、當陣列的索引（星期、月份的名稱）、
//             template 的 {{ }} 與綁定裡直接取值
//   先存進變數、或包成小函式再組字串：同一個檔案裡追得到，一樣擋
// toLocale*（大小寫轉換除外）與 Intl.DateTimeFormat 只會產生給人看的字，一律擋。
// 追不到的：跨檔案傳遞的數字。

import ts from 'typescript'
import { createReport } from '../helpers/report.mjs'
import { flattenString, parseUi, ui, uiFiles } from '../helpers/ui-source.mjs'
import { checkExceptionGuard, checkRule, mustCatch, mustPass } from '../helpers/rule.mjs'

const GETTER = /^get(?:UTC)?(?:FullYear|Month|Date|Day|Hours|Minutes|Seconds)$/
const HOME = 'utils/formDate.ts'

const EXCEPTIONS = [
  {
    file: 'utils/brew.ts', match: /^toLocalInput：/, count: 5, date: '2026-12-01', spec: '《03》§4.1 表單輸入',
    reason: 'datetime-local 的值（YYYY-MM-DDTHH:mm），是給原生控制項與表單讀的，畫面上的字由 pillDate、pillTime 寫',
  },
]

const isFunction = node => ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)

/** 所在的函式名稱（回報與例外比對用） */
function functionName(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (!isFunction(n)) continue
    if (n.name) return n.name.text
    if (ts.isVariableDeclaration(n.parent)) return n.parent.name.getText()
  }
  return '（最外層）'
}

/**
 * 從一個值往外看：'text'（組成文字）、'calc'（日期計算）、或 { name }（存進變數、包成函式，還要看那個名字怎麼用）
 */
function usage(node) {
  for (let n = node; n.parent; n = n.parent) {
    const p = n.parent
    if (ts.isTemplateSpan(p)) return 'text'
    if (ts.isBinaryExpression(p)) {
      const op = p.operatorToken.kind
      if (op === ts.SyntaxKind.PlusToken && flattenString(p) !== null) return 'text'
      if ([ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanEqualsToken,
        ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(op)) return 'calc'
      if (op === ts.SyntaxKind.EqualsToken && p.right === n && ts.isIdentifier(p.left)) return { name: p.left.text }
      if (op === ts.SyntaxKind.PlusEqualsToken && ts.isIdentifier(p.left)) return { name: p.left.text }
    }
    if (ts.isNewExpression(p) && n !== p.expression) return 'calc'
    // 索引：a[值] 是查表（星期的名稱）；值[0] 繼續往外
    if (ts.isElementAccessExpression(p) && n === p.argumentExpression) return 'text'
    if (ts.isConditionalExpression(p) && n === p.condition) return 'calc'
    if (ts.isIfStatement(p)) return 'calc'
    if (ts.isPropertyAccessExpression(p) && n === p.expression && /^(?:padStart|padEnd|toString|toFixed|join)$/.test(p.name.text)) return 'text'
    if (ts.isCallExpression(p) && n !== p.expression) {
      const callee = p.expression.getText()
      if (/(?:^|\.)set[A-Z]\w*$/.test(callee) || /^(?:Date\.UTC|Number|Math\.\w+)$/.test(callee)) {
        if (/^(?:Number|Math\.)/.test(callee)) continue
        return 'calc'
      }
      if (callee === 'String') return 'text'
      continue // 其他函式（pad(值)）：結果怎麼用，繼續往外看
    }
    if (ts.isVariableDeclaration(p) && n === p.initializer) {
      // const { a } = …、const [a] = …：每個名字都算
      return { name: ts.isIdentifier(p.name) ? p.name.text : p.name.getText() }
    }
    if (ts.isReturnStatement(p)) {
      let fn = p.parent
      while (fn && !isFunction(fn)) fn = fn.parent
      if (fn?.name) return { name: fn.name.text }
      if (fn) { n = fn; if (ts.isVariableDeclaration(fn.parent)) return { name: fn.parent.name.getText() } }
    }
    if (ts.isArrowFunction(p) && n === p.body && ts.isVariableDeclaration(p.parent)) return { name: p.parent.name.getText() }
    if (ts.isExpressionStatement(p)) return 'end'
  }
  return 'end'
}

export function dateHits(parsed) {
  const hits = []
  const add = (node, script, why) => hits.push({
    file: parsed.path,
    line: script.line + script.ast.getLineAndCharacterOfPosition(node.getStart(script.ast)).line,
    text: `${functionName(node)}：${node.getText(script.ast)}${why ? `（${why}）` : ''}`,
  })
  const tainted = new Set()
  const each = (fn) => {
    for (const script of parsed.scripts) {
      const visit = (node) => { fn(node, script); ts.forEachChild(node, visit) }
      visit(script.ast)
    }
  }
  const judge = (node, script, why) => {
    const result = usage(node)
    // template：值一路到運算式的最外層，就是直接顯示（{{ }}）或綁給屬性。v-if、v-on 這類指令不顯示
    const shown = script.inTemplate && !/^v-(?!text$|html$)/.test(script.attr)
    if (result === 'text' || (result === 'end' && shown)) add(node, script, why)
    else if (result.name) for (const name of result.name.match(/[\w$]+/g) ?? []) tainted.add(name)
  }

  each((node, script) => {
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text
      if (/^toLocale(?!LowerCase$|UpperCase$)/.test(name)) add(node, script)
      if (name === 'DateTimeFormat' && node.expression.getText(script.ast) === 'Intl') add(node, script)
      if (GETTER.test(name) && ts.isCallExpression(node.parent) && node.parent.expression === node) judge(node.parent, script)
    }
  })
  // 存進變數、包成函式的：看那個名字怎麼用，直到不再冒出新的名字
  const done = new Set()
  while (tainted.size > done.size) {
    const name = [...tainted].find(n => !done.has(n))
    done.add(name)
    each((node, script) => {
      if (!ts.isIdentifier(node) || node.text !== name) return
      const p = node.parent
      const declares = (ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p) || ts.isBindingElement(p)) && p.name === node
      const key = (ts.isPropertyAccessExpression(p) && p.name === node) || (ts.isPropertyAssignment(p) && p.name === node)
      if (!declares && !key) judge(ts.isCallExpression(p) && p.expression === node ? p : node, script, '先存起來再組字串')
    })
  }
  return hits
}

export default function run() {
  const r = createReport('畫面上的日期一律經過 utils/formDate.ts')

  r.section('現在的程式')
  const files = uiFiles().filter(path => path !== HOME)
  r.check(files.length > 100 && uiFiles().includes(HOME), `掃了 ${files.length} 個檔案（${HOME} 以外）`)
  checkRule(r, {
    rule: `${HOME} 以外不自己組畫面上的日期`,
    spec: '《03》§4.1、§4.21 的日期格式',
    fix: `用 ${HOME} 裡現成的函式；沒有要的格式就加在那裡`,
    hits: files.flatMap(path => dateHits(ui(path))),
    exceptions: EXCEPTIONS,
  })

  r.section('反例與正例')
  const code = body => dateHits(parseUi('utils/x.ts', body))
  const vue = (template, script = '') => dateHits(parseUi('components/X.vue', `<script setup lang="ts">${script}</script><template><p>${template}</p></template>`))
  mustCatch(r, code('export const f = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`'), '樣板字串')
  mustCatch(r, code('const pad = (n: number) => String(n).padStart(2, "0")\nexport const f = (d: Date) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`'), '補零再放進樣板字串（原本 BrewShare 的寫法）')
  mustCatch(r, code('export const f = (d: Date) => d.getFullYear() + "/" + d.getMonth()'), '用 + 接字串')
  mustCatch(r, code('export const f = (d: Date) => [d.getMonth() + 1, d.getDate()].join("/")'), 'join')
  mustCatch(r, code('export const f = (d: Date) => String(d.getDate())'), 'String()')
  mustCatch(r, code('export function f(d: Date) {\n  const m = d.getMonth() + 1\n  const label = m\n  return `${label} 月`\n}'), '先存進變數再組字串')
  mustCatch(r, code('const month = (d: Date) => d.getMonth() + 1\nexport const f = (d: Date) => `${month(d)} 月`'), '包成小函式再組字串')
  mustCatch(r, code('function month(d: Date) { return d.getMonth() + 1 }\nexport const f = (d: Date) => month(d) + " 月"'), '包成 function 再組字串')
  mustCatch(r, code('const W = ["日", "一"]\nexport const f = (d: Date) => W[d.getDay()]'), '星期的查表')
  mustCatch(r, code('export const f = (d: Date) => d.toLocaleDateString("zh-TW")'), 'toLocaleDateString')
  mustCatch(r, code('export const f = (d: Date) => new Intl.DateTimeFormat("zh-TW").format(d)'), 'Intl.DateTimeFormat')
  mustCatch(r, vue('{{ d.getMonth() + 1 }}/{{ d.getDate() }}'), 'template 的 {{ }}')
  mustCatch(r, vue('<b :title="d.getFullYear()" />'), 'template 的綁定')
  mustCatch(r, vue('{{ month }} 月', 'const month = new Date().getMonth() + 1'), '程式裡存起來、template 裡顯示')
  mustPass(r, code('export const f = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()'), '當天零時')
  mustPass(r, code('export function f(d: Date) {\n  const start = new Date(d)\n  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))\n  return start\n}'), '一週的起點')
  mustPass(r, code('export const f = (d: Date) => (d.getDay() + 6) % 7\nexport const same = (a: Date, b: Date) => a.getMonth() === b.getMonth()'), '純數字的回傳、比較')
  mustPass(r, code('export const f = (s: string) => s.toLocaleLowerCase()\n// d.getMonth() + "/"'), '大小寫轉換、註解')
  mustPass(r, vue('<b v-if="d.getMonth() === now.getMonth()" @click="pick(d.getDate())" />'), 'template 的 v-if 與事件')
  mustPass(r, code('export const f = (now: Date, then: Date) => {\n  const days = Math.floor((+now - +then) / 86400000)\n  return `${days} 天`\n}'), '天數的計算')
  checkExceptionGuard(r, { ...EXCEPTIONS[0], sample: 'toLocalInput：date.getMonth()' })

  return r.finish()
}
