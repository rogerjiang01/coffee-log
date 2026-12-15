// pnpm shots 開跑前的自我檢查（2026-12-02）：檢查本身壞掉時，「沒過 0」就沒有意義。任何一項不對，shots 直接結束、結束碼 1。
//
//   1. 溢出檢查（inspect.mjs）的反例與正例：餵一段已知的版面，該抓的要抓到、不該抓的不能抓
//   1b. 文字顏色檢查（inspect.mjs 的 textColors，2026-12-15）：<dialog> 裡沒有指定顏色的字（瀏覽器預設的 CanvasText）要抓到純黑；
//       不是 token 的顏色要抓到；token 的顏色、看不到的字不能抓
//   2. 往外的請求：Google Fonts 以外的外部主機（例如正式的 Supabase）一律擋下、記成「往外的請求」，
//      而且那一條不在已知清單裡，會算沒過；Google Fonts 由本機的快取供應，不算

import { applyExceptions } from '../../tests/helpers/rule.mjs'
import { APP } from '../verify/env.mjs'
import { inspect, textColors } from './inspect.mjs'
import { KNOWN } from './known.mjs'

// 卡片：320px 寬的頁面、左右 20px，內距 16px（和表單的卡片一樣）
const card = inner => `<div style="box-sizing:border-box;width:280px;margin:0 20px;padding:0 16px;overflow:hidden">${inner}</div>`
// [說明, 版面（320px 寬）, 該不該抓到]
const CASES = [
  ['超出卡片 24px、只超出視窗 4px：抓到（第一版只看超出視窗的部分）', card('<div style="display:flex"><span style="flex:none;width:36px">酸質</span><div role="radiogroup" aria-label="酸質" style="flex:none;width:244px;margin-left:8px"><button style="width:44px">1</button></div></div>'), true],
  ['超出卡片、完全沒超出視窗：抓到', card('<div style="display:flex"><span style="flex:none;width:200px">標籤</span><button style="flex:none;width:80px">按鈕</button></div>'), true],
  ['文字被卡片的下緣裁掉：抓到', '<div style="height:20px;overflow:hidden"><p style="margin:0;line-height:20px">第一行<br>第二行</p></div>', true],
  ['沒有超出：不抓', card('<button style="width:100%">按鈕</button>'), false],
  ['被框裁掉的純裝飾（照片）：不抓', card('<img alt="" style="display:block;width:400px;height:10px">'), false],
  ['一行截斷（text-overflow: ellipsis）：不抓', card('<p style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:0"><span>很長很長很長很長很長很長很長很長很長很長很長很長的豆名</span></p>'), false],
  ['一行高、換到第二行的店名（data-wrap-clip）：不抓', card('<span data-wrap-clip style="display:flex;flex-wrap:wrap;height:20px;line-height:20px;overflow:hidden"><span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">VERY LONG BEAN NAME VERY LONG BEAN NAME VERY LONG</span><span style="flex:1 1 0%;min-width:3em">店名</span></span>'), false],
  ['同樣的版面沒有 data-wrap-clip：抓到', card('<span style="display:flex;flex-wrap:wrap;height:20px;line-height:20px;overflow:hidden"><span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">VERY LONG BEAN NAME VERY LONG BEAN NAME VERY LONG</span><span style="flex:1 1 0%;min-width:3em">店名</span></span>'), true],
  ['會橫向捲動的容器（比較表）：不抓', card('<div style="overflow-x:auto"><table style="width:600px"><tr><td>欄位</td></tr></table></div>'), false],
  ['只給螢幕閱讀器的（.sr-only）：不抓', '<p style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">已複製連結</p>', false],
  ['position: fixed 的浮層在裁切的容器裡：不抓（不會被一般的上層裁掉）', '<main style="overflow:clip;height:50px"><div role="dialog" style="position:fixed;inset:0 0 auto 0;height:300px">對話框</div></main>', false],
  ['position: absolute、包含區塊在裁切的容器外面：不抓', '<div style="position:relative"><div style="overflow:hidden;height:20px"><span style="position:absolute;top:40px">提示</span></div></div>', false],
]

// 文字顏色：頁面只有一個 token（--text、--muted），[說明, 內容, 該抓到的種類（null 是不該抓）]
const TOKENS = '<style>:root{--text:#1c1917;--muted:#6b645c;--gap:8px}html{color:var(--text)}</style>'
const COLOR_CASES = [
  ['<dialog> 裡沒有指定顏色的字（瀏覽器的預設 CanvasText）：抓到純黑', '<dialog open style="position:static">總時間 0:00</dialog>', 'black'],
  ['同一個 <dialog> 補上 color: var(--text)：不抓', '<dialog open style="position:static;color:var(--text)">總時間 0:00</dialog>', null],
  ['寫死的色碼（不是 token）：抓到', '<p style="color:#123456">提示</p>', 'other'],
  ['token 的顏色：不抓', '<p style="color:var(--muted)">提示</p>', null],
  ['輸入框裡的值是瀏覽器預設的 fieldtext：抓到', '<input value="18">', 'black'],
  ['看不到的純黑（visibility: hidden）：不抓', '<p style="color:#000;visibility:hidden">藏起來的字</p>', null],
  ['完全透明的字（SheetText 沒在輸入時藏起來的 <input>）：不抓', '<input value="衣索比亞" style="color:transparent">', null],
  ['半透明的黑（不是 token）：抓到', '<p style="color:rgba(0,0,0,0.5)">提示</p>', 'other'],
  ['只給螢幕閱讀器的純黑（1px 的框）：不抓', '<p style="color:#000;position:absolute;width:1px;height:1px;overflow:hidden">已複製連結</p>', null],
]

export async function selfTest(browser, env) {
  const problems = []
  const page = await browser.newPage({ viewport: { width: 320, height: 568 } })
  for (const [label, html, expected] of CASES) {
    await page.setContent(`<!doctype html><body style="margin:0;font:16px sans-serif">${html}</body>`)
    const { overflow } = await page.evaluate(inspect)
    if ((overflow.length > 0) !== expected) problems.push(`溢出檢查：${label}——${expected ? '沒抓到' : `誤抓：${overflow.join('；')}`}`)
  }
  for (const [label, html, expected] of COLOR_CASES) {
    await page.setContent(`<!doctype html>${TOKENS}<body style="margin:0;font:16px sans-serif">${html}</body>`)
    const { found } = await page.evaluate(textColors, ['--text', '--muted', '--gap'])
    const kinds = found.map(f => (f.black ? 'black' : 'other'))
    const ok = expected === null ? kinds.length === 0 : kinds.length === 1 && kinds[0] === expected
    if (!ok) problems.push(`文字顏色檢查：${label}——${expected === null ? `誤抓：${found.map(f => `${f.el} ${f.color}`).join('；')}` : `沒抓到（抓到的：${kinds.join('、') || '沒有'}）`}`)
  }
  await page.close()

  // 往外的請求：開一個真的頁面（會載 Google Fonts），再從頁面裡打一個正式 Supabase 形狀的網址
  const { ctx, blocked } = await env.context(browser, { viewport: { width: 390, height: 844 }, user: false })
  const p = await ctx.newPage()
  await p.goto(`${APP}/login`)
  await p.evaluate(() => document.fonts.ready)
  await p.evaluate(() => fetch('https://abcdefghijklmnop.supabase.co/rest/v1/beans').catch(() => {}))
  await ctx.close()
  const origins = [...blocked]
  if (!origins.includes('https://abcdefghijklmnop.supabase.co')) problems.push(`往外的請求：正式 Supabase 的網址沒有被擋下、記下來（記到的：${origins.join('、') || '沒有'}）`)
  if (origins.some(o => /fonts\.(googleapis|gstatic)\.com/.test(o))) problems.push('往外的請求：Google Fonts 被當成往外的請求（應該由本機的快取供應）')
  const { violations } = applyExceptions([{ file: '往外的請求', text: '登入 一般 390：https://abcdefghijklmnop.supabase.co' }], KNOWN.map(k => ({ ...k, file: k.check })))
  if (violations.length !== 1) problems.push('往外的請求：被擋下的請求被已知清單放行了，應該算沒過')

  return { problems, cases: CASES.length + COLOR_CASES.length + 3 }
}
