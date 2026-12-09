// 用 ffmpeg 把錄影一格一格解成像素（2026-12-03）。只在本機跑；需要 ffmpeg 與 ffprobe（`brew install ffmpeg`）。

import { execFileSync, spawn } from 'node:child_process'

export function requireFfmpeg() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }) }
  catch { throw new Error('找不到 ffmpeg：先 `brew install ffmpeg`（CLAUDE.md「測試」的 iPhone 錄影分析）') }
}

/** 錄影的寬高、長度、格數與平均幀率 */
export function probe(file) {
  const out = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,avg_frame_rate,nb_frames,codec_name:format=duration', '-of', 'json', file], { encoding: 'utf8' }))
  const s = out.streams[0]
  const [a, b] = s.avg_frame_rate.split('/').map(Number)
  return { width: s.width, height: s.height, codec: s.codec_name, frames: Number(s.nb_frames) || null, fps: b ? a / b : null, duration: Number(out.format.duration) }
}

/**
 * 逐格讀像素：filter 是 ffmpeg 的濾鏡（例如 crop、scale），輸出的寬高（outW、outH）要和濾鏡的結果一致；
 * pixFmt 是 'rgb24' 或 'gray'。from、to（秒）只解那一段。每一格呼叫 onFrame(buf, index)，buf 只在這次呼叫裡有效。
 * 回傳每一格在錄影裡的時間（秒，來自 showinfo 的 pts_time；錄影是變動幀率時也是真的時間）。
 */
export function readFrames(file, { filter = '', outW, outH, pixFmt = 'rgb24', from, to } = {}, onFrame) {
  const bpp = pixFmt === 'gray' ? 1 : 3
  const size = outW * outH * bpp
  const seek = [...(from != null ? ['-ss', String(from)] : []), ...(to != null ? ['-to', String(to)] : [])]
  const vf = [filter, 'showinfo'].filter(Boolean).join(',')
  const args = ['-hide_banner', '-nostats', '-loglevel', 'info', ...seek, ...(seek.length ? ['-copyts'] : []),
    '-i', file, '-an', '-vf', vf, '-fps_mode', 'passthrough', '-pix_fmt', pixFmt, '-f', 'rawvideo', 'pipe:1']
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const times = []
    let err = '', index = 0, pending = Buffer.alloc(0)
    ff.stderr.on('data', (d) => {
      err += d
      const lines = err.split('\n')
      err = lines.pop()
      for (const line of lines) {
        const m = /\bn:\s*(\d+)\s+pts:\s*\S+\s+pts_time:([-\d.e+]+)/.exec(line)
        if (m) times[Number(m[1])] = Number(m[2])
        else if (/error|invalid|no such file/i.test(line)) err += `${line}\n`  // 留著，失敗時印出來
      }
    })
    ff.stdout.on('data', (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
      while (pending.length >= size) {
        onFrame(pending.subarray(0, size), index++)
        pending = pending.subarray(size)
      }
    })
    ff.on('error', reject)
    ff.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg 結束碼 ${code}\n${err.trim().slice(-800)}`))
      if (pending.length) return reject(new Error(`最後剩下 ${pending.length} bytes，輸出的寬高（${outW}×${outH}）和濾鏡的結果對不上`))
      if (times.length !== index) return reject(new Error(`讀到 ${index} 格，但時間只有 ${times.length} 筆`))
      resolve(times)
    })
  })
}

/** 解出指定時間的一格（rgb24），給 pick 用 */
export async function frameAt(file, t, { width, height }) {
  let out = null
  await readFrames(file, { outW: width, outH: height, from: t, to: t + 0.1 }, (buf) => { if (!out) out = Buffer.from(buf) })
  return out
}
