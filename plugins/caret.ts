// v-caret-end：輸入欄位取得焦點時把游標放在最後面（2026-12-15，規則與原因在 utils/caret.ts）。
//   v-caret-end           數字欄位：一律放在最後面
//   v-caret-end:outside   單行文字：直接點在文字上維持原生，點在標籤、單位、留白處才放在最後面
// 不是 .client 外掛：伺服器端算繪也要認得這個指令（不認得會警告），只是在伺服器上什麼都不做

const detach = new WeakMap<HTMLInputElement, () => void>()

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive<HTMLInputElement>('caret-end', {
    mounted(el, binding) {
      detach.set(el, attachCaret(el, binding.arg === 'outside' ? 'outside' : 'end'))
    },
    unmounted(el) {
      detach.get(el)?.()
      detach.delete(el)
    },
    getSSRProps: () => ({}),
  })
})
