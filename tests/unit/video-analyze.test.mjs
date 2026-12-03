// iPhone 錄影分析的計算（scripts/video/analyze.mjs，2026-12-03）。
// 這裡餵手做的像素與 y 曲線；整條 ffmpeg 的路由 `pnpm video --self-test` 用合成影片驗（不在 pnpm test 裡，要 ffmpeg）。

import { createReport } from '../helpers/report.mjs'
import { findBand, frameDiff, hexToRgb, matchRows, meanLuma, stallSummary, trackSummary, turns } from '../../scripts/video/analyze.mjs'
import { inferScale } from '../../scripts/video/commands.mjs'

const GREEN = [0x46, 0x61, 0x38], WHITE = [252, 249, 241]

/** w×h 的 rgb24，paint(x, y) 回傳那一點的顏色 */
function image(w, h, paint) {
  const buf = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) buf.set(paint(x, y), (y * w + x) * 3)
  return buf
}
const band = (w, h, paint) => findBand(matchRows(image(w, h, paint), w, h, GREEN, 40), w)

/** 從 (時間, y) 的點產生逐格的資料（60 fps，線性內插） */
function series(points) {
  const rows = []
  for (let i = 0; i < points.length - 1; i++) {
    const [t1, y1] = points[i], [t2, y2] = points[i + 1]
    for (let t = t1; t < t2 - 1e-9; t += 1 / 60) rows.push({ t, y: Math.round(y1 + (y2 - y1) * (t - t1) / (t2 - t1)) })
  }
  const [t, y] = points.at(-1)
  rows.push({ t, y })
  return rows
}

export default function run() {
  const r = createReport('iPhone 錄影分析的計算')

  r.section('顏色與倍數')
  r.check(hexToRgb('#466138').join() === '70,97,56' && hexToRgb('466138').join() === '70,97,56', '466138 與 #466138 都讀得懂')
  let threw = false
  try { hexToRgb('green') } catch { threw = true }
  r.check(threw, '（反例）不是六位十六進位的顏色要報錯，不能當成黑色去找')
  r.check(inferScale(1260) === 3 && inferScale(1179) === 3 && inferScale(1206) === 3, '1260、1179、1206 px 是 3 倍（420、393、402 pt）')
  r.check(inferScale(828) === 2, '828 px 是 2 倍（414 pt）')
  r.check(inferScale(1000) === null, '（反例）對不上 iPhone 寬度的不猜，要自己給 --scale')

  r.section('找元素的上下緣')
  const btn = (x, y) => (y >= 10 && y < 30 ? GREEN : WHITE)
  r.check(JSON.stringify(band(20, 50, btn)) === '{"top":10,"bottom":29}', '綠色的列 10–29：上緣 10、下緣 29')
  const withText = (x, y) => (y >= 10 && y < 30 && !(y >= 16 && y < 22) ? GREEN : WHITE)
  r.check(JSON.stringify(band(20, 50, withText)) === '{"top":10,"bottom":29}', '中間 6 列是白字（命中掉下來）：還是同一顆按鈕')
  const two = (x, y) => ((y >= 5 && y < 10) || (y >= 30 && y < 45) ? GREEN : WHITE)
  r.check(band(20, 50, two)?.top === 30, '兩段綠色（5 列與 15 列）：取比較高的那一段')
  const icon = (x, y) => (y >= 10 && y < 30 && x < 6 ? GREEN : WHITE)
  r.check(band(20, 50, icon) === null, '（反例）綠色只佔寬度的 30%（像圖示）：不算')
  const speck = (x, y) => (y >= 10 && y < 12 ? GREEN : WHITE)
  r.check(band(20, 50, speck) === null, '（反例）只有 2 列高：雜訊，不算')
  const near = (x, y) => (y >= 10 && y < 30 ? [0x46 + 20, 0x61 - 15, 0x38 + 10] : WHITE)
  r.check(band(20, 50, near)?.top === 10, '壓縮讓顏色偏了一點（差 27）：還認得')
  const far = (x, y) => (y >= 10 && y < 30 ? [0x7a, 0x9a, 0x5a] : WHITE)
  r.check(band(20, 50, far) === null, '（反例）淺一點的綠（差 84，門檻 40）：不認')

  r.section('亮度與變了的像素')
  r.check(Math.abs(meanLuma(image(4, 4, () => [255, 255, 255]), 4, 4) - 255) < 1e-9 && meanLuma(image(4, 4, () => [0, 0, 0]), 4, 4) === 0, '全白 255、全黑 0')
  r.check(Math.abs(meanLuma(image(4, 4, () => [0, 255, 0]), 4, 4) - 0.7152 * 255) < 1e-9, '純綠是 0.7152 × 255（Rec.709）')
  const a = Buffer.alloc(100, 100)
  const b = Buffer.from(a); b[3] = 105
  const c = Buffer.from(a); c[3] = 130; c[50] = 60
  r.check(frameDiff(a, a).changed === 0, '同一格：變了 0 個像素')
  r.check(frameDiff(a, b).changed === 0, '（反例）一個像素差 5（壓縮的雜訊，≤ 8）：不算變了')
  r.check(frameDiff(a, c).changed === 2, '兩個像素各差 30、40：變了 2 個')

  r.section('停滯格')
  const s1 = stallSummary([1000, 0, 1000, 0, 0, 1000], 20)
  r.check(s1.inMotion === 0.5 && JSON.stringify(s1.runs) === '[{"from":2,"length":1},{"from":4,"length":2}]', `動、停、動、停、停、動：進行中停滯 50%，兩段（${JSON.stringify(s1.runs)}）`)
  const s2 = stallSummary([0, 0, 1000, 5, 1000, 0, 0], 20)
  r.check(Math.abs(s2.inMotion - 1 / 3) < 1e-9 && Math.abs(s2.inWindow - 5 / 7) < 1e-9, '前後靜止的格不算進「進行中」：1/3；整段是 5/7')
  r.check(stallSummary([0, 0, 0], 20).inMotion === 0 && stallSummary([0, 0, 0], 20).motionPairs === 0, '（反例）從頭到尾沒動：沒有「進行中」，不是 100% 停滯')
  r.check(stallSummary([1000, 15, 1000], 20).inMotion === 1 / 3 && stallSummary([1000, 25, 1000], 20).inMotion === 0, '變了 15 個像素算停滯、25 個不算（門檻 20）')

  r.section('追蹤：每一次往上滑')
  const one = trackSummary(series([[0, 2136], [0.5, 2136], [1.0, 1566], [1.3, 1566], [1.6, 2136], [2.5, 2136]]), { scale: 3 })
  r.check(one.rest === 2136 && one.swipes.length === 1 && one.swipes[0].upPx === 570 && one.swipes[0].upPt === 190 && one.swipes[0].returned,
    `往上 570 px 再回來：一次，190 pt，回到原位（${JSON.stringify(one.swipes)}）`)
  const fast = trackSummary(series([[0, 1000], [0.5, 1000], [0.8, 700], [1.1, 980], [1.4, 600], [1.8, 1000], [2.5, 1000]]))
  r.check(fast.swipes.length === 2 && fast.swipes[0].upPx === 300 && fast.swipes[0].thenPx === 20 && !fast.swipes[0].returned && fast.swipes[1].upPx === 400 && fast.swipes[1].returned,
    '連續滑兩次、第一次還沒回到原位就滑第二次：兩次，第一次停在原位上面 20 px')
  r.check(fast.excursions.length === 1, '同一段「離開原位」（中間沒有回到原位）')
  const stuck = trackSummary(series([[0, 1000], [0.5, 1000], [0.8, 700], [2.5, 700]]))
  r.check(stuck.swipes.length === 1 && !stuck.swipes[0].returned && stuck.swipes[0].thenPx === 300, '往上之後停在那裡、錄影結束都沒回來：沒有回到原位')
  const jitter = trackSummary(series([[0, 1000], [0.3, 1002], [0.6, 999], [0.9, 1001], [1.2, 1000]]))
  r.check(jitter.swipes.length === 0 && jitter.excursions.length === 0, '（反例）上下抖 1–2 px（壓縮的邊緣）：不算滑動')
  const down = trackSummary(series([[0, 1000], [0.5, 1000], [0.8, 1200], [1.1, 1000], [2, 1000]]))
  r.check(down.swipes.length === 0 && down.excursions[0]?.downPx === 200, '（反例）往下拉（元素往下）：不算往上滑，記成往下 200 px')
  const gaps = series([[0, 1000], [0.5, 1000], [0.8, 700], [1.1, 1000], [2, 1000]]).map((q, i) => (i % 7 === 3 ? { ...q, y: null } : q))
  r.check(trackSummary(gaps).swipes[0]?.upPx >= 290, '有幾格找不到（null）：照樣量得出來')
  r.check(turns([]).length === 0, '沒有資料：沒有轉折')

  return r.finish()
}
