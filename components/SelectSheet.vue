<script setup lang="ts">
// 選擇頁（2026-12-20，《03》§4.30；Figma「編輯區」A–F）：豆子、器材、產國、處理法、品種、器材型號共用這個外框。
// 取代原本的下拉浮層（useAnchoredPanel）與器材選擇器（EquipmentPicker）。
// 六種的差別只在資料：怎麼分組、每列長什麼樣、能不能新增、是不是必填——那些由呼叫端的 slot 決定，
// 選取的規則（點一列、再點一次、✓、✕）在 utils/selectSheet.ts。
//
// **外框**：原生 <dialog> 的 showModal（焦點鎖定、背景 inert；底下的頁面不能捲是 main.css 的 html:has(dialog:modal)）。
//   第一層從下方 40px 滑入、淡入；關閉往下滑出、淡出（useModalSheet，和碼錶同一套，數值在 utils/sheetMotion.ts）
//   第二層（新增畫面，slot create）從右邊 40px 移入、淡入；‹ 往右退出（同一套，axis 'x'）
//
// **返回鍵、返回手勢、Esc 一次只關最上面一層**（《03》§3「浮層與返回鍵」）：
//   第二層開著  回到清單（emit back），填到一半的內容由呼叫端留著
//   只有第一層  關掉（emit close），這次的改動不算
// 三個圖示：✕ 關掉並捨棄這一層的改動；‹ 回上一層、改動留著；✓ 確定（emit done／createDone）
//
// **標題列**：左上 ✕（第二層是 ‹），標題，右上 ✓（DoneButton）。標題跟著內容捲走，✕ 與 ✓ 浮在原位（HeaderFloat、.page-header--overlay）。
// 內容從標題列底下 32 開始（標題列的下內距 8 ＋ pt-6，和分段子頁相同），第一個東西不論是搜尋框還是卡片都從這裡開始。
//
// **搜尋框**（searchPlaceholder 有給才有；器材沒有）：只有一列的膠囊卡片（FormCard pill，56、28），文字從左邊開始輸入，點進去只出現游標。
//   跟著內容捲動。用手指打開不聚焦（不跳鍵盤），用鍵盤或滑鼠打開時聚焦（useOpenedByTouch）。
//   清單一開始被手指拖動（touchmove）或滾輪捲動，就讓搜尋框失去焦點（鍵盤收起來）。不聽 scroll：鍵盤打開時 iOS 自己會捲一下，那不是使用者在捲
// 打開時如果已選的那一列不在畫面內，捲到它（置中）。

const props = defineProps<{
  open: boolean
  title: string
  /** 搜尋框的提示字。沒給就沒有搜尋框 */
  searchPlaceholder?: string
  /** 第二層（新增畫面）開著 */
  creating?: boolean
  /** 第二層的標題（「新增豆子」「新增磨豆機」） */
  createTitle?: string
  /** 第二層的 ✓ 停用：必填沒填完 */
  createDisabled?: boolean
}>()

const query = defineModel<string>('query', { default: '' })

const emit = defineEmits<{
  /** ✓：確定並關掉 */
  done: []
  /** ✕、返回鍵、Esc（只有第一層時）：關掉，這次的改動不算 */
  close: []
  /** 第二層的 ‹、返回鍵、Esc：回到清單 */
  back: []
  /** 第二層的 ✓ */
  createDone: []
  /** 關閉的動畫結束、<dialog> 關上了：父層可以把它拿掉 */
  closed: []
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const search = ref<HTMLInputElement | null>(null)
const openedByTouch = useOpenedByTouch()

useModalSheet(dialog, () => props.open, {
  onOpened: () => {
    // 用手指打開的：在打開的那一刻就決定，之後清單載入也不再改
    const focusSearch = !openedByTouch.value
    nextTick(() => {
      if (focusSearch) search.value?.focus({ preventScroll: true })
      revealSelected()
    })
  },
  onClosed: () => emit('closed'),
})

useOverlayHistory(() => props.open, () => emit('close'))
useOverlayHistory(() => props.open && !!props.creating, () => emit('back'))

function onCancel() {
  if (props.creating) emit('back')
  else emit('close')
}

/** 已選的那一列不在畫面內時捲到它。清單還沒讀到時沒有，等它出現（呼叫端的資料回來）再捲一次 */
function revealSelected() {
  const box = scroller.value
  const row = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (!box || !row) return false
  const view = box.getBoundingClientRect()
  const rect = row.getBoundingClientRect()
  if (rect.top >= view.top && rect.bottom <= view.bottom) return true
  box.scrollTop += rect.top - view.top - (view.height - rect.height) / 2
  return true
}
defineExpose({ revealSelected })

/** 清單一開始被拖動，搜尋框失去焦點（鍵盤收起來） */
function blurSearch() {
  if (search.value && document.activeElement === search.value) search.value.blur()
}

const layer2 = sheetTransition('x')
</script>

<template>
  <dialog
    ref="dialog"
    class="sheet outline-none"
    tabindex="-1"
    :aria-label="creating ? createTitle : title"
    @cancel.prevent="onCancel"
  >
    <div class="select-sheet" :style="{ background: 'var(--bg)' }">
      <!-- 第一層：清單。第二層開著時整層 inert（讀螢幕軟體與 Tab 只在上面那一層） -->
      <div
        ref="scroller"
        class="select-sheet__scroll"
        :inert="creating || undefined"
        @touchmove.passive="blurSearch"
        @wheel.passive="blurSearch"
      >
        <header class="page-header page-header--overlay flex items-center gap-3 px-5 py-2">
          <HeaderFade />
          <HeaderFloat side="start">
            <!-- 關閉 ✕（Lucide x）：大小與筆畫照 ‹（22px、2.2），同一種 44px 圓鈕（《03》§3 圖示表） -->
            <button type="button" class="header-icon-button" aria-label="關閉" @click="emit('close')">
              <svg
                width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"
                fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </HeaderFloat>
          <h2 class="flex-1 truncate text-heading-m font-medium">{{ title }}</h2>
          <HeaderFloat side="end">
            <DoneButton @click="emit('done')" />
          </HeaderFloat>
        </header>

        <div class="select-sheet__body">
          <FormCard v-if="searchPlaceholder" pill :style="{ marginBottom: 'var(--gap-group)' }">
            <FormRow>
              <div class="sheet-row">
                <input
                  ref="search"
                  v-model="query"
                  type="text"
                  enterkeyhint="search"
                  autocomplete="off"
                  :placeholder="searchPlaceholder"
                  :aria-label="searchPlaceholder"
                  class="sheet-input select-sheet__search"
                >
              </div>
            </FormRow>
          </FormCard>
          <div class="flex flex-col" :style="{ gap: 'var(--gap-section)' }">
            <slot />
          </div>
        </div>
      </div>

      <!-- 第二層：新增畫面。蓋在清單上（底色 --bg），從右邊移入 -->
      <Transition :css="false" @enter="layer2.onEnter" @leave="layer2.onLeave">
        <div v-if="creating" class="select-sheet__layer2">
          <div class="select-sheet__scroll">
            <header class="page-header page-header--overlay flex items-center gap-3 px-5 py-2">
              <HeaderFade />
              <HeaderFloat side="start">
                <button type="button" class="header-icon-button" aria-label="回到清單" @click="emit('back')">
                  <svg
                    width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"
                    fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
                  >
                    <path d="M15.5 4 7.5 12l8 8" />
                  </svg>
                </button>
              </HeaderFloat>
              <h2 class="flex-1 truncate text-heading-m font-medium">{{ createTitle }}</h2>
              <HeaderFloat side="end">
                <DoneButton :disabled="createDisabled" @click="emit('createDone')" />
              </HeaderFloat>
            </header>
            <div class="select-sheet__body">
              <slot name="create" />
            </div>
          </div>
        </div>
      </Transition>
    </div>
  </dialog>
</template>

<style scoped>
/* <dialog class="sheet"> 的直接子元素被撐滿、內縮安全區（main.css 的 dialog:modal.sheet > *） */
.select-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
}
.select-sheet__scroll {
  min-height: 0;
  flex: 1;
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
}
/* 內容從標題列底下 32 開始（標題列的下內距 8 ＋ 24），左右是表單的內距，底部留 64 */
.select-sheet__body {
  margin-inline: auto;
  max-width: var(--content-max);
  padding: 1.5rem var(--form-gutter) 4rem;
}
/* 搜尋框：文字從左邊開始（.sheet-input 預設靠右） */
.select-sheet__search {
  text-align: left;
}
.select-sheet__search::placeholder {
  color: var(--text-placeholder);
}
/* 第二層蓋在第一層上：浮動的 ✕ 與 ✓（z 20）也要蓋住，所以 z 25。安全區和外層一樣內縮 */
.select-sheet__layer2 {
  position: absolute;
  inset: 0;
  z-index: 25;
  display: flex;
  flex-direction: column;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: var(--bg);
}
</style>
