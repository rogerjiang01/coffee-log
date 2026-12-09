// 把原始碼拆成「會出現在介面上的東西」，給 tests/unit/ 的結構檢查用（2026-12-01）。
//
// 用編譯器的語法樹，不用正規式剝註解：註解、正規式字面值、除法、CSS 的 grid-area 都不是字串，
// 在語法樹裡本來就分得開，不會誤判，也不會被字串裡的「//」騙到。
// typescript 與 vue 都是專案本來就有的套件，沒有為了測試多裝東西。

import { readFileSync, readdirSync, statSync } from 'node:fs'
import ts from 'typescript'
import { parse as parseSfc } from 'vue/compiler-sfc'

const root = new URL('../../', import.meta.url)
export const read = path => readFileSync(new URL(path, root), 'utf8')

/** 插值（{{ }} 或 ${ }）在抽出來的文字裡的代號。私有區的字元，不會和真的內容撞到 */
export const VALUE = ''
/** 給人看的寫法：代號換回 ${…} */
export const show = text => text.replaceAll(VALUE, '${…}').replace(/\s+/g, ' ').trim()

export const UI_DIRS = ['components', 'pages', 'composables', 'utils', 'plugins', 'middleware', 'server']

export function listFiles(dir, pattern = /\.(vue|ts)$/) {
  return readdirSync(new URL(`${dir}/`, root)).flatMap((name) => {
    const path = `${dir}/${name}`
    return statSync(new URL(path, root)).isDirectory() ? listFiles(path, pattern) : pattern.test(name) ? [path] : []
  })
}

/** 畫面用到的所有程式檔。layouts/ 這類還沒有的資料夾，之後新增時要加進 UI_DIRS */
export const uiFiles = (dirs = UI_DIRS) => [...dirs.flatMap(dir => listFiles(dir)), 'app.vue', 'error.vue']

const isLiteral = node => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
const isPlus = node => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken

/** 字串、樣板字串、用 + 接起來的字串 → 一整段文字，中間的值換成 VALUE。不是字串回 null */
export function flattenString(node) {
  if (ts.isParenthesizedExpression(node)) return flattenString(node.expression)
  if (isLiteral(node)) return node.text
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => VALUE + span.literal.text).join('')
  if (isPlus(node)) {
    const left = flattenString(node.left)
    const right = flattenString(node.right)
    if (left !== null || right !== null) return (left ?? VALUE) + (right ?? VALUE)
  }
  return null
}

/**
 * 一個檔案 → 介面上的東西：
 *   units     { text, kind, attr, line }。kind：text（template 的文字）、attr（靜態屬性）、string（程式裡的字串）、style（CSS）
 *   elements  template 的每個元素 { tag, props: [{ name, value, line }], line }
 *   scripts   每一段程式 { ast, line, inTemplate }。template 裡的運算式也各是一段
 */
export function parseUi(path, source = read(path)) {
  const units = []
  const elements = []
  const scripts = []

  function script(code, line, { inTemplate = false, attr = null } = {}) {
    // template 的運算式外面包一層括號：物件字面值才不會被當成區塊
    const ast = ts.createSourceFile(path, inTemplate ? `(${code}\n)` : code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    scripts.push({ ast, line, inTemplate, attr })
    const lineOf = node => line + ast.getLineAndCharacterOfPosition(node.getStart(ast)).line
    const visit = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
      // console.* 印的不是畫面上的字
      if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText(ast))) return
      // [a, b].join(' · ')：分隔字元就是兩個值中間的字
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'join'
        && node.arguments[0] && isLiteral(node.arguments[0])) {
        units.push({ text: `${VALUE}${node.arguments[0].text}${VALUE}`, kind: 'string', attr, line: lineOf(node.arguments[0]) })
        visit(node.expression)
        return
      }
      const text = flattenString(node)
      if (text !== null) {
        units.push({ text, kind: 'string', attr, line: lineOf(node) })
        // 接起來的已經算過整段，裡面只再看「值」的部分
        const values = (n) => {
          if (ts.isParenthesizedExpression(n)) values(n.expression)
          else if (ts.isTemplateExpression(n)) n.templateSpans.forEach(span => visit(span.expression))
          else if (isPlus(n) && flattenString(n) !== null) { values(n.left); values(n.right) }
          else if (!isLiteral(n)) visit(n)
        }
        values(node)
        return
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }

  /** 一個元素底下看得到的字，插值換成 VALUE */
  const visibleText = node => (node.type === 2 ? node.content : node.type === 5 ? VALUE : node.type === 1 ? node.children.map(visibleText).join('') : '')

  function template(node) {
    if (node.type === 3) return // 註解
    if (node.type === 5) {
      script(node.content.content, node.loc.start.line, { inTemplate: true, attr: '{{ }}' })
      return
    }
    if (node.type === 1) {
      const props = node.props.map(prop => prop.type === 6
        ? { name: prop.name, value: prop.value?.content ?? '', line: prop.loc.start.line }
        : { name: prop.name === 'bind' ? prop.arg?.content ?? 'v-bind' : `v-${prop.name}`, exp: prop.exp?.content ?? '', line: prop.loc.start.line })
      elements.push({ tag: node.tag, props, line: node.loc.start.line })
      for (const prop of props) {
        if (prop.value !== undefined) units.push({ text: prop.value, kind: 'attr', attr: prop.name, line: prop.line })
        else if (prop.exp && prop.name !== 'v-slot') script(prop.exp, prop.line, { inTemplate: true, attr: prop.name })
      }
    }
    const children = node.children ?? []
    const direct = children.find(child => child.type === 2 && child.content.trim())
    if (direct) units.push({ text: children.map(visibleText).join(''), kind: 'text', attr: null, line: direct.loc.start.line })
    children.forEach(template)
  }

  if (path.endsWith('.vue')) {
    const { descriptor } = parseSfc(source, { filename: path, sourceMap: false })
    for (const block of [descriptor.script, descriptor.scriptSetup]) if (block) script(block.content, block.loc.start.line)
    if (descriptor.template) template(descriptor.template.ast)
    for (const style of descriptor.styles) units.push({ text: style.content, kind: 'style', attr: null, line: style.loc.start.line })
  }
  else if (path.endsWith('.css')) units.push({ text: source, kind: 'style', attr: null, line: 1 })
  else script(source, 1)

  return { path, units, elements, scripts }
}

const cache = new Map()
/** 讀檔並解析，同一次 pnpm test 裡只做一次 */
export function ui(path) {
  if (!cache.has(path)) cache.set(path, parseUi(path))
  return cache.get(path)
}

/** 不是文字的屬性：樣式、路徑、圖形座標、識別碼 */
const NOT_TEXT = new Set(['class', 'style', 'd', 'points', 'viewBox', 'transform', 'to', 'href', 'src', 'srcset', 'key', 'ref', 'is', 'id', 'for', 'name', 'type', 'xmlns'])
/** 會顯示（或被螢幕閱讀器唸出來）的文字 */
export const textUnits = parsed => parsed.units.filter(unit => unit.kind !== 'style' && !NOT_TEXT.has(unit.attr))

/** CSS 拿掉註解；換行留著，行號才對得上 */
export const stripCssComments = css => css.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '))
