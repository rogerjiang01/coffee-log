// 最後一次互動是鍵盤還是點擊（手指、滑鼠、觸控筆）。SelectField 用它決定要不要畫焦點框：
// 原生控制項透明蓋在膠囊上，焦點框要畫在膠囊上，而 select 被手指點到時瀏覽器也可能算它 :focus-visible。
//
// 監聽放在整份文件、capture 階段：點的是列左邊的標籤（label for）時，pointerdown 不在控制項裡。
// 只在瀏覽器裡掛一次；伺服器算繪時一律當成點擊（不畫框，和沒聚焦時一樣）。
//
// 也記最後一次點擊是不是手指（2026-12-20，useOpenedByTouch）：選擇頁用手指打開時不聚焦搜尋框（不跳鍵盤），
// 用鍵盤或滑鼠打開時聚焦。觸控筆算手指（iPad 上一樣會跳出鍵盤）。

type Modality = 'keyboard' | 'pointer'

const modality = ref<Modality>('pointer')
const touch = ref(false)
let installed = false

function install() {
  if (!import.meta.client || installed) return
  installed = true
  document.addEventListener('pointerdown', (event) => {
    modality.value = 'pointer'
    touch.value = event.pointerType === 'touch' || event.pointerType === 'pen'
  }, true)
  document.addEventListener('keydown', (event) => {
    // 單獨按修飾鍵（例如 iOS 外接鍵盤的 Cmd）不算開始用鍵盤操作。
    // 例外是 Tab：Safari 預設 Tab 跳不到連結，要 Option＋Tab——分頁列的四格是連結，
    // 不算的話用 Safari 的鍵盤使用者看不到焦點框（2026-11-25）
    if ((event.metaKey || event.altKey || event.ctrlKey) && event.key !== 'Tab') return
    modality.value = 'keyboard'
  }, true)
}

export function useInputModality() {
  install()
  return readonly(modality)
}

/** 最後一次操作是手指（或觸控筆）的點擊：用鍵盤或滑鼠時是 false */
export function useOpenedByTouch() {
  install()
  return computed(() => modality.value === 'pointer' && touch.value)
}
