// 驗證工具的鎖與建置的指紋（2026-12-11）。
//
// 為什麼要有：shots、radius-audit、hero-contrast、ios-scroll 共用同一個 .output/ 與同一個 port。
// 一支在跑的時候，另一支（或任何 startEnv 的腳本）開頭的 nuxt build 會把 .output/ 換掉：
// 正在跑的 preview 記憶體裡還是舊的檔名表，頁面要的 /_nuxt/*.js 已經不在了，
// 伺服器回 500（ENOENT，瀏覽器的 console 寫「500 (Server Error)」）。2026-12-10 雲端的
// shots 有 26 個狀態因此沒過，2026-12-11 照這個情境重現過（scripts 外的實驗，見回報）。
// 所以：開始前先拿鎖，拿不到就停；跑的期間 .output/ 被換掉也要看得出來。

import fs from 'node:fs'

function alive(pid) {
  try { process.kill(pid, 0); return true }
  catch (e) { return e.code === 'EPERM' }
}

/**
 * 拿鎖。另一個還活著的行程拿著時丟錯（訊息寫它的 pid 與指令）；
 * 拿著的行程已經不在了（上次被強制結束）就接手。回傳 release()
 */
export function acquireLock(file, { pid = process.pid, command = process.argv.slice(1).join(' ') } = {}) {
  if (fs.existsSync(file)) {
    let held = null
    try { held = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
    if (held && held.pid !== pid && alive(held.pid)) {
      throw new Error(`另一支驗證工具還在跑（pid ${held.pid}：${held.command}）。這幾支共用 .output/ 與 port，不能同時跑：等它跑完再開始`)
    }
  }
  fs.writeFileSync(file, JSON.stringify({ pid, command }))
  let released = false
  return function release() {
    if (released) return
    released = true
    try {
      const held = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (held.pid === pid) fs.unlinkSync(file)
    } catch {}
  }
}

/** 建置的指紋：nitro.json 的修改時間與內容。preview 起來之後這個變了，就是 .output/ 被別的建置換掉了 */
export function buildStamp(nitroJson) {
  if (!fs.existsSync(nitroJson)) return null
  return `${fs.statSync(nitroJson).mtimeMs}:${fs.readFileSync(nitroJson, 'utf8')}`
}
