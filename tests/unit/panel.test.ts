// 浮層的 teleport 目標（composables/usePortalTarget.ts）。
//
// 原本這支也測錨定在觸發元素下方的下拉浮層的位置（computePanelPlacement）：那曾經有個高度下限，
// 會讓浮層伸出視窗外、底部的動作永遠點不到。下拉浮層在 2026-12-20 換成全螢幕的選擇頁（SelectSheet），
// 定位的程式與它的測試一起拿掉。

import { resolvePortalTarget } from '../../composables/usePortalTarget.ts'
import { createReport } from '../helpers/report.mjs'

export default function run() {
  const r = createReport('浮層的 teleport 目標（函式）')

  r.section('浮層要 teleport 到哪裡')
  // 原生 <dialog> 用 showModal() 之後，dialog 以外的內容全部 inert。
  // 浮層送 body 就落在那個「以外」——看得見、點下去沒反應、沒有 console 錯誤。
  const fakeDialog = { tagName: 'DIALOG' } as unknown as HTMLElement
  const inDialog = { closest: (sel: string) => (sel === 'dialog' ? fakeDialog : null) }
  const inPage = { closest: () => null }

  r.check(resolvePortalTarget(inDialog) === fakeDialog,
    '在 dialog 裡面時送到那個 dialog——跟著進 top layer 才點得到')
  r.check(resolvePortalTarget(inPage) === 'body', '不在 dialog 裡就照舊送 body')
  r.check(resolvePortalTarget(null) === 'body', '還沒掛載時回 body，不會炸掉')

  // 找的是 dialog 不是 dialog[open]：浮層存在時外層必然開著，
  // 而 [open] 屬性在某些時序下還沒被瀏覽器設上去
  let asked = ''
  resolvePortalTarget({ closest: (sel: string) => { asked = sel; return null } })
  r.check(asked === 'dialog', `查的是 ${asked}，不是 dialog[open]`)

  return r.finish()
}
