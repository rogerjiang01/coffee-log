// iOS 捲動測試的判讀（scripts/ios-scroll/verdict.mjs，2026-12-02）。
// 判讀錯了，工具就會把「被推走」報成「正常停住」：每一類都餵一條已知的 scrollY 曲線，正例與反例都要對。

import { createReport } from '../helpers/report.mjs'
import { judge, parseSamples } from '../../scripts/ios-scroll/verdict.mjs'

/** 從 (時間, y) 的點產生逐格的資料：兩點之間線性內插，每 8ms 一格 */
function series(points, phaseAt = () => '放開') {
  const rows = []
  for (let i = 0; i < points.length - 1; i++) {
    const [t1, y1] = points[i], [t2, y2] = points[i + 1]
    for (let t = t1; t < t2; t += 8) rows.push({ t, phase: phaseAt(t), y: y1 + (y2 - y1) * (t - t1) / (t2 - t1) })
  }
  const [t, y] = points.at(-1)
  rows.push({ t, phase: phaseAt(t), y })
  return rows
}
const drag = (t) => (t < 300 ? '拖曳' : '放開')

export default function run() {
  const r = createReport('iOS 捲動測試的判讀')
  const opts = { distance: 300, maxScroll: 200, releases: [300] }

  r.section('四種結果')
  r.check(judge(series([[0, 0], [300, 1], [1500, 1]], drag), opts).kind === '捲不動', '從頭到尾只動 1px：捲不動')
  r.check(judge(series([[0, 0], [300, 120], [600, 150], [1500, 150]], drag), opts).kind === '正常停住', '放開後減速停在 150：正常停住')
  r.check(judge(series([[0, 0], [300, 260], [700, 200], [1500, 200]], drag), opts).kind === '彈回（拉過頭）', '拉過頭到 260（可捲到 200）再回到 200：iOS 正常的回彈')
  const back = judge(series([[0, 0], [300, 150], [500, 0], [1500, 0]], drag), opts)
  r.check(back.kind === '彈回（沒有拉過頭）' && /回到頂端/.test(back.text), `沒有拉過頭也跳回 0：要看的那一種，並寫出回到頂端（${back.text}）`)
  const pushed = judge(series([[0, 0], [300, 100], [400, 100], [1200, 100], [1250, 132], [2000, 132]], drag), opts)
  r.check(pushed.kind === '被推走' && /\+32/.test(pushed.text), `停在 100 八百毫秒之後自己移到 132：被推走（${pushed.text}）`)

  r.section('反例：不該報的不能報')
  r.check(judge(series([[0, 0], [300, 100], [1200, 100.4], [2000, 100]], drag), opts).kind === '正常停住', '停住之後只抖 0.4px（取樣的誤差）：不算被推走')
  r.check(judge(series([[0, 0], [300, 100], [1500, 101]], drag), opts).kind === '正常停住', '放開後慢慢多走 1px 的慣性尾巴：不算被推走')
  r.check(judge(series([[0, 0], [300, 150], [400, 149], [1500, 149]], drag), opts).kind === '正常停住', '放開時往回 1px：不算彈回（門檻 2px）')
  r.check(judge(series([[0, 0], [300, -60], [700, 0], [1500, 0]], drag), { ...opts, distance: -300 }).kind === '彈回（拉過頭）', '往下拖、頂端拉過頭再回到 0：方向反過來也是正常的回彈')

  r.section('連續拖幾次：每一次放開各看一段，取最嚴重的')
  const multi = series([[0, 0], [200, 150], [600, 150], [800, 260], [1200, 200], [2000, 200]], t => (t < 200 || (t >= 600 && t < 800) ? '拖曳' : '放開'))
  const m = judge(multi, { ...opts, releases: [200, 800] })
  r.check(m.segments.length === 2 && m.segments[0].kind === '正常停住' && m.kind === '彈回（拉過頭）', `第一次停住、第二次拉過頭：整體是拉過頭（${m.segments.map(s => s.kind).join('、')}）`)
  r.check(!judge(multi, { ...opts, releases: [200, 800] }).segments.some(s => s.kind === '被推走'), '第一次停住之後的第二次拖曳不算被推走（拖曳那一段不算在第一段裡）')

  r.section('CSV')
  const rows = parseSamples('t_ms,phase,scroll_y\n0.0,準備,0.00\n8.2,拖曳,4.50\n')
  r.check(rows.length === 2 && rows[1].t === 8.2 && rows[1].phase === '拖曳' && rows[1].y === 4.5, 'App 寫的 CSV 讀得回來')

  return r.finish()
}
