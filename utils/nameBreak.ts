// 使用者自己取的名稱（沖煮手法、器材）在哪裡斷行（2026-12-10，《03》§4.7「名稱的斷行」）。
//
// 名稱只在空格斷行，字中間不斷。空格分三種：
//   不斷  空格兩邊都是英文字母或數字（Rao Spin、Stagg EKG、V60 02）
//   不斷  「·」前面的空格：不會有一行以「·」開頭
//   可斷  其他空格：中文與英文之間（五段式｜Rao Spin）、「·」後面（Fellow ·｜Stagg EKG）、兩個中文詞之間（月兔印｜細口壺）
//
// nameSegments 把名稱照「可斷」的空格切成幾段；畫面上每一段是一個 inline-block（NameText）：
// 放得下就照常排，放不下就整段換到下一行。
//
// **一段比整行還寬時**（一長串英文，例如 Comandante C40 MK4 Nitro Blade）：那一段在自己裡面換行，
// 先在段裡的空格斷，**但最後一個英文詞和前一個詞不拆開**（段裡那個空格換成不斷行的空格 U+00A0），
// 「·」前面的空格也是不斷行的空格；沒有空格可斷時才從字中間斷（CSS 的 overflow-wrap: anywhere），不會撐出卡片。

/** 不斷行的空格（NO-BREAK SPACE） */
export const NBSP = '\u00A0'

const WORD_END = /[A-Za-z0-9]$/
const WORD_START = /^[A-Za-z0-9]/
// 「·」開頭的詞（器材型錄的「品牌 · 型號」）。寫成正規式：tests/unit/middle-dot.test.mjs 不把正規式當成介面文字
const DOT_START = /^·/

/** 空格前後這兩個詞之間能不能斷行 */
function canBreak(before: string, after: string) {
  if (DOT_START.test(after)) return false
  return !(WORD_END.test(before) && WORD_START.test(after))
}

/**
 * 名稱切成段：段與段之間是可斷的空格（畫面上的一般空格），段裡的空格平常不斷。
 * 段裡「·」前面的空格與最後一對英文詞之間的空格已經換成 NBSP（一段比整行還寬時也不拆開）
 */
export function nameSegments(name: string): string[] {
  const groups: string[][] = []
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const last = groups.at(-1)
    if (last && !canBreak(last.at(-1)!, word)) last.push(word)
    else groups.push([word])
  }
  return groups.map((words) => {
    // 段裡的每一個空格：「·」前面的一律不斷；英文詞之間的，只有最後一個不斷
    const lastPair = words.findLastIndex((word, i) => i > 0 && !DOT_START.test(word))
    return words.reduce((text, word, i) => {
      if (i === 0) return word
      const glue = DOT_START.test(word) || i === lastPair ? NBSP : ' '
      return `${text}${glue}${word}`
    }, '')
  })
}
