// 全螢幕浮層（原生 <dialog> 的 showModal）的開與關，加上進場、退場的動畫（utils/sheetMotion.ts）。碼錶與選擇頁共用。
//
// - 打開：showModal()，焦點放在 dialog 本身（不畫焦點框；Tab 從第一個按鈕開始，《03》§4.8 同一個理由），從下方滑入
// - 關閉：往下滑出，**等動畫結束才 close()**。history 那一筆在關閉的當下就退掉（useOverlayHistory 跟著 open，flush: 'sync'），
//   畫面只是晚 200ms 消失。動畫結束後呼叫 onClosed：父層這時才可以把元件拿掉，否則動畫還沒開始就被卸載
// - 關閉的途中又打開：停掉退場的動畫、不 close，留在原位
// 捲動鎖定是 main.css 的 html:has(dialog:modal)，關閉動畫期間 dialog 還開著，鎖到動畫結束。
//
// immediate：父層常用 v-if 掛載元件，掛載時 open 已經是 true，少了 immediate 永遠等不到 false→true

export function useModalSheet(
  dialog: Ref<HTMLDialogElement | null>,
  open: () => boolean,
  options: { onOpened?: (el: HTMLDialogElement) => void, onClosed?: () => void } = {},
) {
  let closing: Animation | null = null

  watch(open, (value) => {
    nextTick(async () => {
      const el = dialog.value
      if (!el) return
      if (value) {
        if (closing) {
          closing.cancel()
          closing = null
        }
        if (el.open) return
        el.showModal()
        el.focus({ preventScroll: true })
        sheetMotion(el, 'in')
        options.onOpened?.(el)
        return
      }
      if (!el.open || closing) return
      const animation = sheetMotion(el, 'out')
      if (!animation) {
        el.close()
        options.onClosed?.()
        return
      }
      closing = animation
      try {
        await animation.finished
      }
      catch {
        return // 被 cancel：關閉途中又打開了
      }
      if (closing !== animation) return
      closing = null
      el.close()
      animation.cancel() // 拿掉 fill: forwards 留下的位移，下次打開從頭滑
      options.onClosed?.()
    })
  }, { immediate: true })
}
