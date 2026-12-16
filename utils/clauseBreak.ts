// 對話框內文的斷行（2026-12-15，《03》§4.8「內文的換行」）。
//
// 中文沒有空格，瀏覽器可以在任兩個字之間換行；內文原本的 text-wrap: pretty 為了避免最後一行太短，
// 又會把換行點往前挪，剛好挪到詞中間（「分段會一｜併刪除」「本次｜的計時紀錄」）。
// CSS 的 word-break: keep-all 在 WebKit 對中文沒有作用（2026-12-15 試過，反而從字中間斷），所以在文字裡切。
//
// 規則：只在標點（，。、；：？！）後面換行。clauseSegments 把內文切成段，每段到標點為止（標點留在段尾，
// 後面緊接的右括號、右引號也留在同一段）；畫面上每一段是一個 inline-block（ClauseText）：
// 放得下就照常排，放不下就整段換到下一行；某一段比一行還長時，才在那一段裡面換行。

const BREAK_AFTER = '，。、；：？！'
const CLOSING = '」』）〉》】'

export function clauseSegments(text: string): string[] {
  const segments: string[] = []
  let current = ''
  const chars = [...text]
  for (let i = 0; i < chars.length; i++) {
    current += chars[i]
    if (!BREAK_AFTER.includes(chars[i]!)) continue
    while (i + 1 < chars.length && CLOSING.includes(chars[i + 1]!)) current += chars[++i]
    segments.push(current)
    current = ''
  }
  if (current) segments.push(current)
  return segments
}
