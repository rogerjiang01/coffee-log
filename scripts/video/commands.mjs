// iPhone 錄影分析的四種量測（2026-12-03）。run.mjs（pnpm video）與 self-test.mjs 共用這裡。
// 座標一律是錄影的實體像素（px）；結果另外換算成 pt（÷ scale，iPhone 是 3 或 2，見 inferScale）。

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { findBand, frameDiff, hexToRgb, matchRows, meanLuma, stallSummary, trackSummary } from './analyze.mjs'
import { frameAt, probe, readFrames } from './frames.mjs'

/**
 * px → pt 的倍數。iPhone 的螢幕錄影是實體像素：寬 ÷ 3（或 ÷ 2）落在 iPhone 的邏輯寬度上就是那個倍數。
 * 例：1260 px ÷ 3 ＝ 420 pt（iPhone Air）、1179 ÷ 3 ＝ 393（iPhone 15／16）、1206 ÷ 3 ＝ 402（16 Pro／17）。
 * 寬度不在表裡（例如裁過、縮過的錄影）時要自己給 --scale
 */
const IPHONE_PT_WIDTHS = [320, 375, 390, 393, 402, 414, 420, 428, 430, 440]
export function inferScale(width) {
  for (const s of [3, 2]) if (width % s === 0 && IPHONE_PT_WIDTHS.includes(width / s)) return s
  return null
}

const r1 = v => Math.round(v * 10) / 10
const r3 = v => Math.round(v * 1000) / 1000
const csv = (head, rows) => `${head.join(',')}\n${rows.map(r => r.join(',')).join('\n')}\n`
const html = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>
body { font: 14px/1.5 -apple-system, sans-serif; margin: 24px; max-width: 960px; color: #222; background: #fff }
h1 { font-size: 18px } h2 { font-size: 15px; margin: 24px 0 4px } table { border-collapse: collapse } td, th { padding: 2px 10px 2px 0; text-align: left }
svg { width: 100%; height: auto; background: #fafafa; border: 1px solid #ddd }
svg path { fill: none; stroke: #2e6b30; stroke-width: 1.5 } svg text { font-size: 10px; fill: #666 } svg .grid { stroke: #ddd }
svg rect.still { fill: #b3261e; opacity: .35 }
.sheet { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px }
.sheet figure { margin: 0 } .sheet img { width: 100%; display: block; border: 1px solid #ddd } .sheet figcaption { font: 12px ui-monospace, monospace }
</style><h1>${title}</h1>${body}`

/** 折線圖：x 是時間（秒），y 往下是數值變大（invert：y 是畫面上的位置時，往上是往上） */
function lineChart(points, { label, invert = false, marks = [] } = {}) {
  const p = points.filter(q => q.v != null)
  if (!p.length) return '<p>（沒有資料）</p>'
  const W = 900, H = 260, P = 44
  const t0 = points[0].t, t1 = points.at(-1).t || t0 + 1
  const lo = Math.min(...p.map(q => q.v)), hi = Math.max(...p.map(q => q.v)), span = hi - lo || 1
  const X = t => P + ((t - t0) / (t1 - t0 || 1)) * (W - P - 8)
  const Y = v => invert ? 8 + ((v - lo) / span) * (H - P - 8) : H - P - ((v - lo) / span) * (H - P - 8)
  let d = '', pen = false
  for (const q of points) {
    if (q.v == null) { pen = false; continue }
    d += `${pen ? 'L' : 'M'}${X(q.t).toFixed(1)},${Y(q.v).toFixed(1)}`; pen = true
  }
  const ticks = [lo, (lo + hi) / 2, hi].map(v => `<line class="grid" x1="${P}" x2="${W - 8}" y1="${Y(v)}" y2="${Y(v)}"/><text x="2" y="${Y(v) + 4}">${r1(v)}</text>`).join('')
  const ms = marks.map(m => `<rect class="still" x="${X(m.t)}" y="8" width="${Math.max(1, X(m.t + m.dt) - X(m.t))}" height="${H - P - 8}"/>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${ticks}${ms}<path d="${d}"/>
<text x="${P}" y="${H - 14}">${r3(t0)} s</text><text x="${W - 60}" y="${H - 14}">${r3(t1)} s</text><text x="${W / 2 - 40}" y="${H - 14}">${label}</text></svg>`
}

/** 錄影檔：路徑，或 tmp-screenshots/recordings/ 裡檔名含這段字的那一支 */
export function resolveRecording(root, arg) {
  if (fs.existsSync(arg)) return path.resolve(arg)
  const dir = path.join(root, 'tmp-screenshots/recordings')
  const hits = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => !f.startsWith('.') && f.includes(arg)) : []
  if (hits.length === 1) return path.join(dir, hits[0])
  throw new Error(hits.length ? `「${arg}」符合好幾支：${hits.join('、')}` : `找不到錄影「${arg}」（路徑，或 tmp-screenshots/recordings/ 裡的檔名片段）`)
}

/** 輸出資料夾：tmp-screenshots/video/<錄影檔名，不含副檔名>/ */
export function outDir(root, file) {
  const dir = path.join(root, 'tmp-screenshots/video', path.basename(file).replace(/\.[^.]+$/, ''))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** 往上滑之後往回走到哪裡（下一個轉折，或最後一格） */
export const thenText = w => (w.returned ? '回到原位' : w.thenPx > 0 ? `往回走到離原位還有 ${w.thenPt} pt` : `往回走過頭，到原位下面 ${-w.thenPt} pt`)

const write = (dir, name, ext, text) => { fs.writeFileSync(path.join(dir, `${name}.${ext}`), text); return path.join(dir, `${name}.${ext}`) }
const span = (info, from, to) => `${r3(from ?? 0)}–${r3(to ?? info.duration)} 秒`

// ── a. 縮圖總覽 ─────────────────────────────────────────────
/** 每 every 秒一張縮圖（every 為 0 時每一格都抽），寬 width px，標上錄影裡的時間。輸出 <name>/NNNN.jpg 與 <name>.html */
export async function sheet(file, dir, { every = 0.25, width = 180, from, to, name = 'sheet' } = {}) {
  const info = probe(file)
  const sub = path.join(dir, name)
  fs.rmSync(sub, { recursive: true, force: true }); fs.mkdirSync(sub)
  const pick = every > 0 ? `fps=${1 / every}:round=near,` : ''
  const seek = [...(from != null ? ['-ss', String(from)] : []), ...(to != null ? ['-to', String(to)] : [])]
  const times = await new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-nostats', '-loglevel', 'info', ...seek, ...(seek.length ? ['-copyts'] : []), '-i', file, '-an',
      '-vf', `${pick}scale=${width}:-2,showinfo`, '-fps_mode', 'passthrough', '-q:v', '4', path.join(sub, '%04d.jpg')])
    const t = []
    let err = ''
    ff.stderr.on('data', (d) => { err += d })
    ff.on('close', (code) => {
      for (const m of err.matchAll(/\bn:\s*(\d+)\s+pts:\s*\S+\s+pts_time:([-\d.e+]+)/g)) t[Number(m[1])] = Number(m[2])
      code === 0 ? resolve(t) : reject(new Error(`ffmpeg 結束碼 ${code}\n${err.slice(-800)}`))
    })
  })
  const figs = times.map((t, i) => `<figure><img src="${name}/${String(i + 1).padStart(4, '0')}.jpg" loading="lazy" alt=""><figcaption>${t.toFixed(3)} s · #${i + 1}</figcaption></figure>`)
  const out = write(dir, name, 'html', html(`縮圖總覽：${path.basename(file)}`,
    `<p>${info.width}×${info.height}、${r1(info.fps)} fps、${r3(info.duration)} 秒；${span(info, from, to)}，${every > 0 ? `每 ${every} 秒一張` : '每一格'}，共 ${times.length} 張。時間是錄影裡的時間。</p><div class="sheet">${figs.join('')}</div>`))
  return { count: times.length, times, out }
}

// ── 取色：pick ─────────────────────────────────────────────
/** 某個時間、某一點附近（5×5）的平均顏色：追蹤之前先用它取按鈕的顏色 */
export async function pick(file, { at, x, y }) {
  const info = probe(file)
  const buf = await frameAt(file, at, info)
  let r = 0, g = 0, b = 0, n = 0
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const xx = Math.min(info.width - 1, Math.max(0, x + dx)), yy = Math.min(info.height - 1, Math.max(0, y + dy))
    const i = (yy * info.width + xx) * 3
    r += buf[i]; g += buf[i + 1]; b += buf[i + 2]; n++
  }
  return [r, g, b].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('')
}

// ── b. 追蹤顏色明確的元素的 y ─────────────────────────────────
/**
 * 每一格在 x 範圍（xs = [左, 右)，避開按鈕上的字）裡找顏色和 color 相近（tol）的那一段列，記下上下緣。
 * ys = [上, 下) 可以排除狀態列之類的地方。結果的 y 都是整張畫面的 px，另外換算成 pt
 */
export async function track(file, dir, { color, tol = 40, xs, ys, from, to, scale, name = 'track', minFrac = 0.5 } = {}) {
  const info = probe(file)
  scale ??= inferScale(info.width)
  if (!scale) throw new Error(`寬 ${info.width} px 對不上 iPhone 的邏輯寬度，要給 --scale`)
  const [x0, x1] = xs ?? [0, info.width]
  const [y0, y1] = ys ?? [0, info.height]
  const w = x1 - x0, h = y1 - y0
  const rgb = hexToRgb(color)
  const bands = []
  const times = await readFrames(file, { filter: `crop=${w}:${h}:${x0}:${y0}`, outW: w, outH: h, from, to }, (buf) => {
    const b = findBand(matchRows(buf, w, h, rgb, tol), w, { minFrac })
    bands.push(b && { top: b.top + y0, bottom: b.bottom + y0 })
  })
  const rows = times.map((t, i) => ({ t, y: bands[i]?.top ?? null, bottom: bands[i]?.bottom ?? null }))
  const summary = trackSummary(rows, { scale })
  const heights = rows.filter(r => r.y != null).map(r => r.bottom - r.y + 1).sort((a, b) => a - b)
  summary.heightPx = heights.length ? heights[heights.length >> 1] : null
  write(dir, name, 'csv', csv(['t_s', 'top_px', 'bottom_px', 'top_pt', 'offset_pt'],
    rows.map(r => [r3(r.t), r.y ?? '', r.bottom ?? '', r.y == null ? '' : r1(r.y / scale), r.y == null || summary.rest == null ? '' : r1((r.y - summary.rest) / scale)])))
  write(dir, name, 'json', JSON.stringify({ file: path.basename(file), color, tol, xs: [x0, x1], ys: [y0, y1], from, to, scale, summary }, null, 2))
  const sw = summary.swipes.map((w, i) => `<tr><td>${i + 1}</td><td>${r3(w.at)} s</td><td>${w.upPt} pt（${w.upPx} px）</td><td>${r3(w.thenAt)} s，${thenText(w)}</td></tr>`).join('')
  const ex = summary.excursions.map((e, i) => `<tr><td>${i + 1}</td><td>${r3(e.from)}–${r3(e.to)} s</td><td>往上 ${e.upPt} pt（${e.upPx} px，${r3(e.upAt)} s）</td><td>往下 ${e.downPt} pt</td><td>${e.returned ? `${r3(e.back)} s 回到原位` : '沒有回到原位'}</td></tr>`).join('')
  const out = write(dir, name, 'html', html(`追蹤 #${color}：${path.basename(file)}`,
    `<p>x ${x0}–${x1} px、y ${y0}–${y1} px，顏色差 ≤ ${tol}；${span(info, from, to)}，${rows.length} 格，找到 ${summary.found} 格。換算：÷ ${scale}（${info.width} px ＝ ${info.width / scale} pt）。
原位（第一格的上緣）${summary.rest ?? '—'} px ＝ ${summary.restPt ?? '—'} pt，高 ${summary.heightPx ?? '—'} px。</p>
<h2>上緣的 y（pt，往上是畫面上方）</h2>${lineChart(rows.map(r => ({ t: r.t, v: r.y == null ? null : r.y / scale })), { label: '上緣 y（pt）', invert: true })}
<h2>每一次往上滑</h2><table><tr><th>#</th><th>最高點</th><th>比原位高</th><th>接著往回走到</th></tr>${sw}</table>
<h2>每一次離開原位（連續滑、中間沒有回到原位的併成一段）</h2><table><tr><th>#</th><th>期間</th><th>最遠往上</th><th>最遠往下</th><th>回來</th></tr>${ex}</table>`))
  return { rows, summary, out }
}

// ── c. 區域的平均亮度 ─────────────────────────────────────────
/** region = [x, y, w, h]（px）的平均亮度（Rec.709，0–255），每一格一筆 */
export async function luma(file, dir, { region, from, to, name = 'luma' } = {}) {
  const info = probe(file)
  const [x, y, w, h] = region ?? [0, 0, info.width, info.height]
  const values = []
  const times = await readFrames(file, { filter: `crop=${w}:${h}:${x}:${y}`, outW: w, outH: h, from, to }, (buf) => { values.push(meanLuma(buf, w, h)) })
  const rows = times.map((t, i) => ({ t, v: values[i] }))
  const vs = values
  const summary = { frames: rows.length, first: r1(vs[0]), last: r1(vs.at(-1)), min: r1(Math.min(...vs)), max: r1(Math.max(...vs)) }
  write(dir, name, 'csv', csv(['t_s', 'luma'], rows.map(r => [r3(r.t), r3(r.v)])))
  write(dir, name, 'json', JSON.stringify({ file: path.basename(file), region: [x, y, w, h], from, to, summary }, null, 2))
  const out = write(dir, name, 'html', html(`區域亮度：${path.basename(file)}`,
    `<p>區域 x ${x}、y ${y}、${w}×${h} px；${span(info, from, to)}，${rows.length} 格。亮度是 Rec.709 的係數加權（0 黑、255 白），沒有線性化。
第一格 ${summary.first}、最後 ${summary.last}、最低 ${summary.min}、最高 ${summary.max}。</p>${lineChart(rows, { label: '平均亮度（0–255）' })}`))
  return { rows, summary, out }
}

// ── d. 停滯格 ─────────────────────────────────────────────────
/**
 * 相鄰兩格（region 裡，灰階）變了的像素 ≤ threshold 的算停滯。level：差多少算「變了」（0–255）。
 * 結果有兩種比例（見 analyze.mjs 的 stallSummary）：整段的、動畫進行中的
 */
export async function stall(file, dir, { region, from, to, threshold = 20, level = 8, name = 'stall' } = {}) {
  const info = probe(file)
  const [x, y, w, h] = region ?? [0, 0, info.width, info.height]
  const diffs = []
  let prev = null
  const times = await readFrames(file, { filter: `crop=${w}:${h}:${x}:${y}`, outW: w, outH: h, pixFmt: 'gray', from, to }, (buf) => {
    if (prev) diffs.push(frameDiff(prev, buf, level))
    prev = Buffer.from(buf)
  })
  const summary = stallSummary(diffs.map(d => d.changed), threshold)
  const fps = info.fps
  write(dir, name, 'csv', csv(['t_s', 'changed_px', 'mean_diff', 'still'],
    diffs.map((d, i) => [r3(times[i + 1]), d.changed, r3(d.mean), d.changed <= threshold ? 1 : 0])))
  write(dir, name, 'json', JSON.stringify({ file: path.basename(file), region: [x, y, w, h], from, to, threshold, level, fps, summary: { ...summary, runs: summary.runs.map(r => ({ ...r, t: times[r.from] })) } }, null, 2))
  const pct = v => `${r1(v * 100)}%`
  const marks = summary.runs.map(r => ({ t: times[r.from - 1], dt: (times[r.from + r.length - 1] ?? times.at(-1)) - times[r.from - 1] }))
  const out = write(dir, name, 'html', html(`停滯格：${path.basename(file)}`,
    `<p>區域 x ${x}、y ${y}、${w}×${h} px；${span(info, from, to)}，${times.length} 格（${diffs.length} 組相鄰）。差 &gt; ${level} 的像素算變了，變了 ≤ ${threshold} 個算停滯。</p>
<table><tr><td>動畫進行中（第一次動到最後一次動，${summary.motionPairs} 組）</td><td><b>${pct(summary.inMotion)}</b></td></tr>
<tr><td>整段</td><td>${pct(summary.inWindow)}</td></tr><tr><td>進行中連續停滯的段</td><td>${summary.runs.length} 段，最長 ${Math.max(0, ...summary.runs.map(r => r.length))} 格</td></tr></table>
<h2>每一格變了的像素（紅色是動畫進行中的停滯）</h2>${lineChart(diffs.map((d, i) => ({ t: times[i + 1], v: d.changed })), { label: '變了的像素', marks })}`))
  return { diffs, times, summary, out }
}
