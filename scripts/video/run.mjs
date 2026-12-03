// iPhone 錄影分析（2026-12-03）：從螢幕錄影量畫面上實際畫出來的東西。**只在本機跑，不在 pnpm test 裡**；需要 ffmpeg。
//
// 錄影放 tmp-screenshots/recordings/（不進版本庫）。<錄影> 是路徑，或那個資料夾裡檔名的一段（例如 08-45-12）。
// 座標都是錄影的實體像素（px）；結果另外換算成 pt（iPhone 的錄影是 3 倍或 2 倍，從寬度判斷，判斷不了時給 --scale）。
// 時間（--from、--to、--at）是錄影裡的秒數。
//
//   pnpm video <錄影> sheet [--every 0.25] [--width 180]            a. 縮圖總覽，每張標時間（--every 0 ＝ 每一格）
//   pnpm video <錄影> pick --at 7 --point 100,2200                  取某一點的顏色（追蹤前先取）
//   pnpm video <錄影> track --color 466138 --x 90-300 [--y 300-2736] [--tol 40]
//                                                                  b. 追蹤顏色明確的元素（例如主要按鈕）的上緣 y；第一格的位置是「原位」，--from 要從靜止的時候開始
//   pnpm video <錄影> luma --region 0,0,1260,600                    c. 區域的平均亮度
//   pnpm video <錄影> stall [--region x,y,w,h] [--threshold 20] [--level 8]
//                                                                  d. 停滯格：相鄰兩格沒變的比例
//   pnpm video --self-test                                          用 ffmpeg 產生合成影片，四項量出來要和設定值一致
//
// 共用：--from 秒、--to 秒（只看一段）、--name 輸出檔名（預設是指令名；同一支錄影量好幾次時用來分開）。
// 輸出在 tmp-screenshots/video/<錄影檔名>/：<name>.csv（逐格）、<name>.json（摘要）、<name>.html（圖）。

import { fileURLToPath } from 'node:url'
import { luma, outDir, pick, resolveRecording, sheet, stall, thenText, track } from './commands.mjs'
import { requireFfmpeg } from './frames.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

function parse(argv) {
  const pos = [], opt = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2)
      opt[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true
    }
    else pos.push(argv[i])
  }
  return { pos, opt }
}
const num = v => (v == null ? undefined : Number(v))
const range = v => (v == null ? undefined : v.split('-').map(Number))
const list = v => (v == null ? undefined : v.split(',').map(Number))

const { pos, opt } = parse(process.argv.slice(2))
requireFfmpeg()
const started = Date.now()

if (opt['self-test']) {
  const { selfTest } = await import('./self-test.mjs')
  process.exit((await selfTest(ROOT)) ? 0 : 1)
}

const [arg, cmd] = pos
if (!arg || !cmd) {
  console.error('用法：pnpm video <錄影> sheet|pick|track|luma|stall [選項]；pnpm video --self-test。說明在 scripts/video/run.mjs 開頭')
  process.exit(1)
}
const file = resolveRecording(ROOT, arg)
const common = { from: num(opt.from), to: num(opt.to), ...(opt.name ? { name: opt.name } : {}) }
const took = () => `${((Date.now() - started) / 1000).toFixed(1)} 秒`

if (cmd === 'pick') {
  const [x, y] = list(opt.point)
  console.log(`${num(opt.at)} s、(${x}, ${y}) 附近 5×5 的平均：${await pick(file, { at: num(opt.at), x, y })}`)
}
else if (cmd === 'sheet') {
  const r = await sheet(file, outDir(ROOT, file), { ...common, every: num(opt.every) ?? 0.25, width: num(opt.width) ?? 180 })
  console.log(`縮圖 ${r.count} 張，${took()}：${r.out}`)
}
else if (cmd === 'track') {
  if (!opt.color) throw new Error('track 要給 --color（先用 pick 取色）')
  const r = await track(file, outDir(ROOT, file), { ...common, color: opt.color, tol: num(opt.tol), xs: range(opt.x), ys: range(opt.y), scale: num(opt.scale) })
  const s = r.summary
  console.log(`${r.rows.length} 格、找到 ${s.found} 格，${took()}。原位 ${s.rest ?? '—'} px ＝ ${s.restPt ?? '—'} pt（÷ ${s.scale}）`)
  console.log('  每一次往上滑：')
  for (const [i, w] of s.swipes.entries()) console.log(`    ${i + 1}. ${w.at.toFixed(3)} s 最高，比原位高 ${w.upPt} pt（${w.upPx} px）；${w.thenAt.toFixed(3)} s ${thenText(w)}`)
  console.log('  每一次離開原位：')
  for (const [i, e] of s.excursions.entries()) console.log(`    ${i + 1}. ${e.from.toFixed(3)}–${e.to.toFixed(3)} s：最遠往上 ${e.upPt} pt（${e.upPx} px）、往下 ${e.downPt} pt；${e.returned ? `${e.back.toFixed(3)} s 回到原位` : '沒有回到原位'}`)
  console.log(r.out)
}
else if (cmd === 'luma') {
  const r = await luma(file, outDir(ROOT, file), { ...common, region: list(opt.region) })
  console.log(`${r.rows.length} 格，${took()}：第一格 ${r.summary.first}、最後 ${r.summary.last}、最低 ${r.summary.min}、最高 ${r.summary.max}`)
  console.log(r.out)
}
else if (cmd === 'stall') {
  const r = await stall(file, outDir(ROOT, file), { ...common, region: list(opt.region), threshold: num(opt.threshold), level: num(opt.level) })
  const pct = v => `${(v * 100).toFixed(1)}%`
  console.log(`${r.times.length} 格，${took()}：動畫進行中的停滯 ${pct(r.summary.inMotion)}（${r.summary.motionPairs} 組）、整段 ${pct(r.summary.inWindow)}`)
  console.log(r.out)
}
else {
  console.error(`不認得的指令「${cmd}」：sheet、pick、track、luma、stall`)
  process.exit(1)
}
