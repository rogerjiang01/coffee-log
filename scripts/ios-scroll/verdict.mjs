// iOS 捲動測試的判讀（2026-12-02）：從逐格的 scrollY 判斷這一次拖曳的結果。純函式，tests/unit/ios-scroll-verdict.test.mjs 有正例與反例。
//
// 四種結果（一次拖曳可以有好幾段：count > 1 時每一次放開各看一段，取最嚴重的那一段）：
//   捲不動    從頭到尾移動不到 2px
//   被推走    放開後停住（連續 250ms 內變化 ≤ 0.5px），之後位置又變了 1.5px 以上——沒有人碰它，頁面自己改了捲動位置。
//             12-01 的捲動錯誤是這一種：可捲距離改變時，捲動錨點把位置推走
//   彈回      放開後往拖曳的反方向走了 2px 以上。分兩種：
//             - 拉過頭（超出可捲的範圍）再回到邊界：iOS 正常的回彈
//             - 沒有拉過頭也往回走：要看（例如放開後跳回頂端）
//   正常停住  以上皆非
// 嚴重的順序：捲不動 ＞ 被推走 ＞ 彈回（沒拉過頭）＞ 彈回（拉過頭）＞ 正常停住

const STABLE_MS = 250
const STABLE_PX = 0.5
const PUSHED_PX = 1.5
const BACK_PX = 2

/** CSV（t_ms,phase,scroll_y）→ [{ t, phase, y }] */
export function parseSamples(csv) {
  return csv.trim().split('\n').slice(1).map((line) => {
    const [t, phase, y] = line.split(',')
    return { t: Number(t), phase, y: Number(y) }
  })
}

/** 放開之後的一段：第一次停住的位置與時間（沒有停住是 null） */
function firstStable(rows) {
  for (let i = 0; i < rows.length; i++) {
    let lo = rows[i].y, hi = rows[i].y
    for (let j = i + 1; j < rows.length; j++) {
      lo = Math.min(lo, rows[j].y); hi = Math.max(hi, rows[j].y)
      if (hi - lo > STABLE_PX) break
      if (rows[j].t - rows[i].t >= STABLE_MS) return { index: i, y: rows[i].y, t: rows[i].t }
    }
  }
  return null
}

const RANK = { 捲不動: 4, 被推走: 3, '彈回（沒有拉過頭）': 2, '彈回（拉過頭）': 1, 正常停住: 0 }

/** 一段（某一次放開到下一次按下）的判讀 */
function judgeSegment(rows, dir, maxScroll) {
  const final = rows.at(-1).y
  const stable = firstStable(rows)
  if (stable) {
    const later = rows.slice(stable.index)
    const worst = later.reduce((m, r) => (Math.abs(r.y - stable.y) > Math.abs(m - stable.y) ? r.y : m), stable.y)
    if (Math.abs(worst - stable.y) > PUSHED_PX) {
      const at = later.find(r => Math.abs(r.y - stable.y) > PUSHED_PX).t
      return { kind: '被推走', text: `被推走：停在 ${round(stable.y)} 之後，放開後 ${round(at - rows[0].t)}ms 自己移到 ${round(final)}（${signed(final - stable.y)}）` }
    }
  }
  const ys = rows.map(r => r.y)
  const extreme = dir > 0 ? Math.max(...ys) : Math.min(...ys)
  const back = (extreme - final) * dir
  if (back > BACK_PX) {
    const over = dir > 0 ? extreme > maxScroll + 1 : extreme < -1
    if (over) return { kind: '彈回（拉過頭）', text: `彈回：拉過頭到 ${round(extreme)}（可捲到 ${round(maxScroll)}），回到 ${round(final)}——iOS 正常的回彈` }
    return { kind: '彈回（沒有拉過頭）', text: `彈回：沒有拉過頭（最遠 ${round(extreme)}，可捲到 ${round(maxScroll)}）也往回走了 ${round(back)}px，停在 ${round(final)}${final <= 1 ? '（回到頂端）' : ''}` }
  }
  return { kind: '正常停住', text: `正常停住：${round(final)}` }
}

/**
 * rows：逐格的 { t, phase, y }；distance：手指往上的距離（決定方向）；maxScroll：可捲的範圍；releases：每一次放開的時間（ms）
 * 回傳 { kind, text, segments }：kind 是最嚴重那一段的類別，text 是一句判讀
 */
export function judge(rows, { distance, maxScroll, releases }) {
  const dir = Math.sign(distance) || 1
  const y0 = rows[0].y
  const moved = Math.max(...rows.map(r => Math.abs(r.y - y0)))
  if (moved < BACK_PX) return { kind: '捲不動', text: `捲不動：從頭到尾移動 ${round(moved)}px`, segments: [] }
  const segments = releases.map((release, i) => {
    const end = releases[i + 1] ?? Infinity
    // 下一次按下之前為止（「準備」「按下」之後就是下一次的拖曳）
    const next = rows.findIndex(r => r.t > release && r.t < end && (r.phase === '按下' || r.phase === '拖曳'))
    const seg = rows.filter((r, k) => r.t >= release && r.t < end && (next < 0 || k < next))
    return seg.length ? judgeSegment(seg, dir, maxScroll) : { kind: '正常停住', text: '（放開後沒有取樣）' }
  })
  const worst = segments.reduce((w, s) => (RANK[s.kind] > RANK[w.kind] ? s : w))
  const text = segments.length > 1 ? `${worst.text}（${segments.length} 次拖曳裡最嚴重的一次；每一次：${segments.map(s => s.kind).join('、')}）` : worst.text
  return { kind: worst.kind, text, segments }
}

const round = v => Math.round(v)
const signed = v => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v))}`
