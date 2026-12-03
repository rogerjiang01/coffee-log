// iPhone 錄影分析的計算（2026-12-03）：只處理已經解出來的像素（rgb24 或 gray 的 Buffer），不碰 ffmpeg。
// 純函式，tests/unit/video-analyze.test.mjs 有正例與反例；scripts/video/self-test.mjs 再用 ffmpeg 產生的合成影片整段驗一次。

/** 'ff8800'、'#ff8800' → [r, g, b] */
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) throw new Error(`顏色要寫成六位的十六進位（例如 4b5e3c），收到「${hex}」`)
  const n = parseInt(m[1], 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

/** 每一列有幾個像素和指定的顏色相近（RGB 的歐氏距離 ≤ tol）。buf 是 rgb24，w×h */
export function matchRows(buf, w, h, [r, g, b], tol) {
  const counts = new Uint32Array(h)
  const t2 = tol * tol
  for (let y = 0; y < h; y++) {
    let c = 0
    for (let x = 0, i = y * w * 3; x < w; x++, i += 3) {
      const dr = buf[i] - r, dg = buf[i + 1] - g, db = buf[i + 2] - b
      if (dr * dr + dg * dg + db * db <= t2) c++
    }
    counts[y] = c
  }
  return counts
}

/**
 * 從每一列的命中數找出元素的上下緣：命中數 ≥ 寬度 × minFrac 的列算「是這個元素」，
 * 中間斷開不超過 gap 列的併成一段（按鈕裡的白字會讓幾列的命中數掉下來），取最高的一段。
 * 回傳 { top, bottom }（含），或找不到時 null。minHeight：比這矮的段不算（雜訊）
 */
export function findBand(counts, w, { minFrac = 0.5, gap = 8, minHeight = 4 } = {}) {
  const need = w * minFrac
  let best = null, cur = null, miss = 0
  for (let y = 0; y < counts.length; y++) {
    if (counts[y] >= need) {
      if (cur) cur.bottom = y
      else cur = { top: y, bottom: y }
      miss = 0
    }
    else if (cur && ++miss > gap) {
      if (!best || cur.bottom - cur.top > best.bottom - best.top) best = cur
      cur = null; miss = 0
    }
  }
  if (cur && (!best || cur.bottom - cur.top > best.bottom - best.top)) best = cur
  return best && best.bottom - best.top + 1 >= minHeight ? best : null
}

/** rgb24 的平均亮度（Rec.709 的係數，0–255；沒有做線性化，量的是畫面上的數值） */
export function meanLuma(buf, w, h) {
  let s = 0
  const n = w * h
  for (let i = 0; i < n * 3; i += 3) s += 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]
  return s / n
}

/**
 * 兩格（gray）之間「變了的像素」有幾個：差的絕對值 > level（預設 8，0–255）。
 * 不用平均差：一個小元素移動 1px 時平均差只有零點幾，和壓縮的雜訊分不開；數變了的像素就分得開。
 * 也回傳平均差（mean），只是給人看的
 */
export function frameDiff(a, b, level = 8) {
  let changed = 0, s = 0
  for (let i = 0; i < a.length; i++) {
    const d = a[i] > b[i] ? a[i] - b[i] : b[i] - a[i]
    s += d
    if (d > level) changed++
  }
  return { changed, mean: s / a.length }
}

/**
 * 停滯格：diffs[i] 是第 i 格和第 i+1 格之間變了的像素數（frameDiff 的 changed）。≤ threshold 的那一格（第 i+1 格）算停滯——畫面沒有更新。
 * 兩種比例：
 *   inWindow  整段裡停滯的比例（前後本來就靜止的部分也算進去）
 *   inMotion  只看「第一次動」到「最後一次動」之間：動畫進行中卡住的比例（11 月量主圖動畫的「停滯格」是這一種）
 * runs：連續停滯的段（只列在動的期間裡的），每段 { from, length }（from 是格的索引）
 */
export function stallSummary(diffs, threshold) {
  const still = diffs.map(d => d <= threshold)
  const first = still.indexOf(false), last = still.lastIndexOf(false)
  const count = arr => arr.filter(Boolean).length
  const motion = first < 0 ? [] : still.slice(first, last + 1)
  const runs = []
  for (let i = first; i >= 0 && i <= last; i++) {
    if (!still[i]) continue
    let j = i
    while (j + 1 <= last && still[j + 1]) j++
    runs.push({ from: i + 1, length: j - i + 1 })
    i = j
  }
  return {
    pairs: diffs.length,
    inWindow: diffs.length ? count(still) / diffs.length : 0,
    motionPairs: motion.length,
    inMotion: motion.length ? count(motion) / motion.length : 0,
    motionFrom: first < 0 ? null : first, motionTo: last < 0 ? null : last + 1,
    runs,
  }
}

/**
 * 元素位置的摘要。rows：[{ t, y }]（y 是 px，找不到時 null）；scale：px → pt 的倍數（iPhone 是 2 或 3）。
 * 「原位」是這一段第一格（找得到元素的第一格）的 y：--from 要從靜止的時候開始。
 * （不用「出現最多次的 y」：往上滑之後停在那裡的時間比較長時，原位會被當成停住的位置）離開原位超過 tol px 的連續一段是一次「離開」：
 * 往上最多幾 pt、往下最多幾 pt、多久，以及最後有沒有回到原位（差 ≤ tol）。
 */
export function trackSummary(rows, { scale = 1, tol = 2 } = {}) {
  const seen = rows.filter(r => r.y != null)
  if (!seen.length) return { found: 0, frames: rows.length, rest: null, excursions: [], swipes: [] }
  const rest = seen[0].y
  const pt = px => Math.round((px / scale) * 10) / 10
  const excursions = []
  let cur = null
  for (const r of rows) {
    const off = r.y == null ? null : r.y - rest
    if (off != null && Math.abs(off) > tol) {
      if (!cur) cur = { from: r.t, to: r.t, up: 0, down: 0, upAt: r.t, missing: 0 }
      cur.to = r.t
      if (-off > cur.up) { cur.up = -off; cur.upAt = r.t }
      cur.down = Math.max(cur.down, off)
    }
    else if (off == null && cur) { cur.missing++; cur.to = r.t }
    else if (cur) { cur.back = r.t; excursions.push(cur); cur = null }
  }
  if (cur) excursions.push(cur)
  return {
    found: seen.length, frames: rows.length, rest, restPt: pt(rest), scale,
    excursions: excursions.map(e => ({
      from: e.from, to: e.to, upPx: e.up, upPt: pt(e.up), downPx: e.down, downPt: pt(e.down),
      upAt: e.upAt, returned: e.back != null, back: e.back ?? null, missing: e.missing,
    })),
    swipes: swipes(seen, rest, tol).map(s => ({ ...s, upPt: pt(s.upPx), thenPt: pt(s.thenPx) })),
  }
}

/**
 * 轉折點：y 往同一個方向走，反過來超過 hysteresis px 才算轉折（擋掉壓縮造成的 1–2px 抖動）。
 * 回傳 [{ t, y, kind }]：kind 'top' 是元素到最高（y 最小）、'bottom' 是到最低
 */
export function turns(rows, hysteresis = 6) {
  const out = []
  if (!rows.length) return out
  const y0 = rows[0].y
  let dir = 0  // -1：往上走（y 變小）；1：往下走；0：還沒動
  let ext = rows[0]
  for (const r of rows) {
    if (dir === 0) {
      if (Math.abs(r.y - y0) > hysteresis) { dir = r.y < y0 ? -1 : 1; ext = r }
    }
    else if (dir < 0) {
      if (r.y < ext.y) ext = r
      else if (r.y > ext.y + hysteresis) { out.push({ t: ext.t, y: ext.y, kind: 'top' }); dir = 1; ext = r }
    }
    else if (r.y > ext.y) ext = r
    else if (r.y < ext.y - hysteresis) { out.push({ t: ext.t, y: ext.y, kind: 'bottom' }); dir = -1; ext = r }
  }
  if (dir < 0) out.push({ t: ext.t, y: ext.y, kind: 'top' })  // 錄影結束時還在往上（沒有回來）
  return out
}

/**
 * 每一次往上滑：元素離開原位往上、到最高點（upPx：比原位高幾 px），接著往回走到的下一個轉折或最後一格（thenPx：那時離原位還差幾 px，
 * 0 ＝ 回到原位；正的是還在原位上面、負的是超過原位往下）。連續快速滑時下一次常在回到原位之前就開始，所以 thenPx 不一定是 0
 */
function swipes(rows, rest, tol) {
  const ts = turns(rows)
  const out = []
  ts.forEach((p, i) => {
    if (p.kind !== 'top' || rest - p.y <= tol) return
    const next = ts[i + 1] ?? rows.at(-1)
    out.push({ at: p.t, upPx: rest - p.y, thenAt: next.t, thenPx: rest - next.y, returned: Math.abs(rest - next.y) <= tol })
  })
  return out
}
