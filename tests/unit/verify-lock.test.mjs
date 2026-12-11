// 驗證工具的鎖與建置指紋（scripts/verify/lock.mjs，2026-12-11）。
// 鎖沒擋住的話，第二支工具開頭的 nuxt build 會換掉第一支正在用的 .output/，頁面的 JS 全部 500。

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createReport } from '../helpers/report.mjs'
import { acquireLock, buildStamp } from '../../scripts/verify/lock.mjs'

export default async function run() {
  const r = createReport('驗證工具的鎖')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-lock-'))
  const file = path.join(dir, '.verify.lock')

  r.section('拿鎖與放開')
  const release = acquireLock(file, { command: 'shots' })
  r.check(fs.existsSync(file), '拿到鎖時寫下鎖檔')
  // 反例：另一個還活著的行程拿著鎖 → 第二支要被擋下，訊息寫出是誰
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'])
  fs.writeFileSync(file, JSON.stringify({ pid: other.pid, command: 'radius-audit' }))
  let refused = null
  try { acquireLock(file) } catch (e) { refused = e.message }
  r.check(refused && refused.includes(String(other.pid)) && refused.includes('radius-audit'), `另一支還在跑：擋下並寫出它的 pid 與指令（${refused}）`)
  other.kill()
  await new Promise(done => other.on('exit', done))
  let taken = true
  try { acquireLock(file)() } catch { taken = false }
  r.check(taken, '拿著鎖的行程已經不在了（上次被強制結束）：接手')
  fs.writeFileSync(file, JSON.stringify({ pid: 999999999, command: 'x' }))
  release()
  r.check(fs.existsSync(file), '放開時只刪自己的鎖：別人的鎖檔留著')
  fs.rmSync(file)

  r.section('建置的指紋')
  const nitro = path.join(dir, 'nitro.json')
  r.check(buildStamp(nitro) === null, '沒有建置：null')
  fs.writeFileSync(nitro, '{"date":"a"}')
  const before = buildStamp(nitro)
  r.check(buildStamp(nitro) === before, '沒有重新建置：指紋不變')
  fs.writeFileSync(nitro, '{"date":"b"}')
  r.check(buildStamp(nitro) !== before, '重新建置過（nitro.json 換了）：指紋變了')

  fs.rmSync(dir, { recursive: true })
  return r.finish()
}
