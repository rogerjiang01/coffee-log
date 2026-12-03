// iPhone 錄影分析的自我檢查（2026-12-03）：pnpm video --self-test。
// 用 ffmpeg 產生知道答案的合成影片（HEVC、和 iPhone 錄影一樣的編碼），四項量測量出來要和設定值一致；不一致時結束碼 1。
// 合成影片與量測結果在 tmp-screenshots/video/synthetic-*/（不進版本庫）。

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { stallSummary } from './analyze.mjs'
import { luma, outDir, sheet, stall, track } from './commands.mjs'

const FPS = 60

/** lavfi 的來源與濾鏡 → HEVC 的 mp4（VideoToolbox 硬體編碼，和 iPhone 錄影同一種；沒有的話退回 libx265） */
function make(file, inputs, graph, { full = false } = {}) {
  const encoders = execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' })
  const codec = /hevc_videotoolbox/.test(encoders) ? ['-c:v', 'hevc_videotoolbox', '-b:v', '20M'] : ['-c:v', 'libx265', '-crf', '18']
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs.flatMap(i => ['-f', 'lavfi', '-i', i]),
    '-filter_complex', `${graph},format=${full ? 'yuvj420p' : 'yuv420p'}`, ...codec, ...(full ? ['-color_range', 'pc'] : []), '-tag:v', 'hvc1', file])
}

export async function selfTest(root) {
  const dir = path.join(root, 'tmp-screenshots/video/_synthetic')
  fs.mkdirSync(dir, { recursive: true })
  const rows = []  // [項目, 設定, 量到, 通過]
  const check = (item, want, got, ok) => rows.push([item, want, got, ok])
  const started = Date.now()

  // ── 移動：iPhone Air 的大小（1260×2736，3 倍），綠色按鈕 1140×166 停在 2136，0.5–1.0 秒往上 570 px（190 pt），停 0.3 秒，0.3 秒回到原位。
  //    左上另有一個 60×60 的綠色方塊（像狀態列的圖示），不能被當成按鈕
  const Y = t => (t < 0.5 ? 2136 : t < 1.0 ? 2136 - 570 * (t - 0.5) / 0.5 : t < 1.3 ? 1566 : t < 1.6 ? 1566 + 570 * (t - 1.3) / 0.3 : 2136)
  const yExpr = 'if(lt(t,0.5),2136,if(lt(t,1.0),2136-570*(t-0.5)/0.5,if(lt(t,1.3),1566,if(lt(t,1.6),1566+570*(t-1.3)/0.3,2136))))'
  const move = path.join(dir, 'synthetic-move.mp4')
  make(move, [`color=c=0xfcf9f1:s=1260x2736:r=${FPS}:d=2.5`, `color=c=0x466138:s=1140x166:r=${FPS}:d=2.5`, `color=c=0x466138:s=60x60:r=${FPS}:d=2.5`],
    `[0][2]overlay=120:60[a];[a][1]overlay=x=60:y='${yExpr}':eval=frame:format=rgb`)
  const tr = await track(move, outDir(root, move), { color: '466138', xs: [90, 300] })
  const errs = tr.rows.map(r => (r.y == null ? Infinity : Math.abs(r.y - Math.trunc(Y(Math.round(r.t * FPS) / FPS)))))
  const worst = Math.max(...errs)
  check('b 追蹤：每一格的上緣', `照設定的曲線（${tr.rows.length} 格）`, `最大誤差 ${worst} px（${(worst / 3).toFixed(1)} pt）`, worst <= 2)
  check('b 追蹤：原位', '2136 px ＝ 712 pt', `${tr.summary.rest} px ＝ ${tr.summary.restPt} pt`, Math.abs(tr.summary.rest - 2136) <= 1)
  const sw = tr.summary.swipes
  check('b 追蹤：往上滑幾次、最遠多少', '1 次，570 px ＝ 190 pt', sw.map(w => `${w.upPx} px ＝ ${w.upPt} pt`).join('、') || '沒有', sw.length === 1 && Math.abs(sw[0].upPx - 570) <= 2)
  check('b 追蹤：回到原位', '1.6 秒回到原位', sw[0] ? `${sw[0].returned ? '回到原位' : '沒有回到'}，離開原位到 ${tr.summary.excursions[0]?.back?.toFixed(3)} s` : '—',
    !!sw[0]?.returned && Math.abs((tr.summary.excursions[0]?.back ?? 0) - 1.6) <= 2 / FPS)
  const none = await track(move, outDir(root, move), { color: 'b3261e', xs: [90, 300], name: 'track-absent' })
  check('b 追蹤（反例）：畫面上沒有的顏色', '每一格都找不到', `找到 ${none.summary.found} 格`, none.summary.found === 0)

  // ── 縮圖總覽：2.5 秒、每 0.25 秒一張 → 10 張，時間是 0、0.25、…、2.25
  const sh = await sheet(move, outDir(root, move), { every: 0.25 })
  const offBy = Math.max(...sh.times.map((t, i) => Math.abs(t - i * 0.25)))
  check('a 縮圖總覽：每 0.25 秒一張', '10 張，時間 0–2.25 s', `${sh.count} 張，時間最多差 ${(offBy * 1000).toFixed(1)} ms`, sh.count === 10 && offBy <= 1 / FPS)
  const all = await sheet(move, outDir(root, move), { every: 0, name: 'sheet-all', width: 60 })
  check('a 縮圖總覽：每一格', `${2.5 * FPS} 張`, `${all.count} 張`, all.count === 2.5 * FPS)

  // ── 亮度：390×844，灰底 128；區域（100, 200, 200×200）0.5–1.5 秒從 0 線性變到 255。
  //    和 iPhone 的錄影一樣是全範圍（color_range=pc）、BT.709；直接寫 YUV（Y ＝ 亮度，色差 128）。
  //    先畫 RGB 再轉成一般的有限範圍 YUV 的話，轉換本身就會差到 3，量不出是誰的誤差
  const L = t => Math.min(255, Math.max(0, 255 * (t - 0.5)))
  const lum = path.join(dir, 'synthetic-luma.mp4')
  const inBox = 'between(X,100,299)*between(Y,200,399)'
  make(lum, [`color=c=gray:s=390x844:r=${FPS}:d=2`], `[0]format=yuvj420p,geq=lum='if(${inBox},255*clip(T-0.5,0,1),128)':cb=128:cr=128,setparams=range=pc:colorspace=bt709:color_trc=bt709:color_primaries=bt709`, { full: true })
  const lu = await luma(lum, outDir(root, lum), { region: [110, 210, 180, 180] })
  const lerr = lu.rows.map(r => Math.abs(r.v - L(Math.round(r.t * FPS) / FPS)))
  const lworst = Math.max(...lerr)
  check('c 亮度：區域每一格', `0.5–1.5 s 從 0 到 255（${lu.rows.length} 格）`, `最大誤差 ${lworst.toFixed(1)}（${(lworst / 2.55).toFixed(1)}%）`, lworst <= 2)
  const bg = await luma(lum, outDir(root, lum), { region: [0, 0, 80, 80], name: 'luma-bg' })
  check('c 亮度（反例）：區域外沒有變', '一直是 128', `${bg.summary.min}–${bg.summary.max}`, bg.summary.min >= 126 && bg.summary.max <= 130)

  // ── 停滯格：390×844，80×80 的方塊在第 30–120 格每格往右 3 px；每 m 格重複前一格一次（畫面沒更新）
  for (const m of [0, 10, 4]) {
    const K = n => { const c = Math.min(120, Math.max(30, n)); return m ? c - Math.floor(c / m) : c }
    const f = path.join(dir, `synthetic-stall-${m}.mp4`)
    const c = 'clip(n,30,120)'
    make(f, [`color=c=white:s=390x844:r=${FPS}:d=2.5`, `color=c=0x2e6b30:s=80x80:r=${FPS}:d=2.5`],
      `[0][1]overlay=x='20+3*(${m ? `${c}-floor(${c}/${m})` : c})':y=300:eval=frame:format=rgb`)
    const frames = 2.5 * FPS
    const want = stallSummary(Array.from({ length: frames - 1 }, (_, i) => (K(i + 1) === K(i) ? 0 : 1000)), 20)
    const st = await stall(f, outDir(root, f))
    const pct = x => `${(x * 100).toFixed(1)}%`
    check(`d 停滯格：${m ? `每 ${m} 格停一格` : '沒有停'}`, `進行中 ${pct(want.inMotion)}（${want.motionPairs} 組）`, `進行中 ${pct(st.summary.inMotion)}（${st.summary.motionPairs} 組）`,
      Math.abs(st.summary.inMotion - want.inMotion) < 1e-9 && st.summary.motionPairs === want.motionPairs)
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  const ok = rows.every(r => r[3])
  const table = ['| 項目 | 設定 | 量到 | |', '|---|---|---|---|', ...rows.map(([a, b, c, d]) => `| ${a} | ${b} | ${c} | ${d ? '✓' : '✗'} |`)].join('\n')
  fs.writeFileSync(path.join(dir, 'report.md'), `# 錄影分析的自我檢查（${seconds} 秒）\n\n${table}\n`)
  console.log(table)
  console.log(`${ok ? '全部通過' : '有沒通過的'}，${seconds} 秒：${path.join(dir, 'report.md')}`)
  return ok
}
