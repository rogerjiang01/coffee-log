<script setup lang="ts">
// 「完成」：右上角 44px 的 --accent 圓形按鈕，中間是 --on-accent 的勾勾（《03》§3 圖示表的「完成」）。
// 結算頁、分段子頁、選擇頁、器材的新增與編輯頁共用。
// floating：結算頁右上角、浮在主圖與內容上的那一顆，加陰影 --header-button-shadow（和分享鈕、頁首的圓鈕同一個；2026-11-28）。
// 分段子頁的在標題列裡，不浮，不加。
// 按下時放大到 1.06 倍（2026-12-15，main.css 的 .press-grow，頁首按鈕同一組）；減少動態效果時改成 --accent-active。
//
// disabled（2026-12-20，選擇頁的新增畫面：必填沒填完）：底色 --control-inactive、勾勾 --text-placeholder，按了沒反應、不放大
// （.press-grow 只在 :not(:disabled) 放大）。用原生的 disabled：讀螢幕軟體會唸「停用」，鍵盤也點不到。
//
// **名稱預設是「完成」，不是「儲存」**：分段子頁、選擇頁、結算頁的 ✓ 不寫資料庫。分段子頁上按它只是回到表單，改動要等表單的「儲存」才寫進去；
// 叫「儲存」會讓人以為已經存好，就直接離開表單（2026-11-17）。
// label（2026-12-21）：**只有器材的新增、編輯頁傳「儲存」**（儲存中傳「儲存中」）——那兩頁的 ✓ 會寫進資料庫，和上面相反（《03》§3 圖示表）。
//
// busy（2026-12-21，器材頁儲存中）：外觀不變，按了沒反應（不能連按）；不用原生的 disabled，焦點留在按鈕上，
// 讀螢幕軟體唸的名稱由 label 換成「儲存中」。

const props = withDefaults(defineProps<{ floating?: boolean, disabled?: boolean, busy?: boolean, label?: string }>(), { label: '完成' })
const emit = defineEmits<{ click: [] }>()

function onClick() {
  if (props.busy) return
  emit('click')
}
</script>

<template>
  <button
    type="button"
    :aria-label="label"
    :aria-busy="busy || undefined"
    :disabled="disabled"
    class="press-grow flex shrink-0 items-center justify-center rounded-full"
    :style="{ width: 'var(--touch-min)', height: 'var(--touch-min)', boxShadow: floating ? 'var(--header-button-shadow)' : undefined }"
    @click="onClick"
  >
    <svg
      width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" stroke-width="2.18" stroke-linecap="round" stroke-linejoin="round"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  </button>
</template>

<style scoped>
/* 底色寫在這裡、不寫在 style：減少動態效果時按下要能換底色。
   變深寫在這裡、不靠 main.css 的 --press-bg：main.css 的規則在 @layer 裡，蓋不過這裡沒有 layer 的 background */
button {
  background: var(--accent);
  color: var(--on-accent);
}
button:disabled {
  background: var(--control-inactive);
  color: var(--text-placeholder);
}
@media (prefers-reduced-motion: reduce) {
  button:active:not(:disabled) {
    background: var(--accent-active);
  }
}
</style>
