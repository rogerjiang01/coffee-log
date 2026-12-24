<script setup lang="ts">
// ›（Lucide chevron-right，20px，--icon-muted；《03》§3）。三個地方共用同一個：
//   - 列表的列右側（TwoLineRow 的 to，2026-11-29 起 20px）
//   - 設定頁的「隱私說明」（2026-12-24）
//   - 選擇欄位沒選值時，提示字的右邊（SheetPill 的 empty，2026-12-20，《03》§4.1）
// 線條實際 2px：24 格線、顯示 20 時 stroke-width 2.4（tests/unit/icon-stroke.test.mjs）。
// 純裝飾（aria-hidden）：列的名稱或欄位的標籤已經說了它是什麼。
</script>

<template>
  <svg
    width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" class="shrink-0"
    fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"
    :style="{ color: 'var(--icon-muted)' }"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
</template>
