<script setup lang="ts">
// 拍豆袋辨識的按鈕（《03》§4.26，Figma 3731:2329「從照片讀取（按鈕）ver2」）。
//
// 外觀照 Figma 的新元素：--ai-gradient 底、白字粗體、左邊 sparkles-2。**尺寸照程式現有的按鈕規則，不照 Figma 的 52px**（Roger 2026-12-10：
// 元件用程式碼裡的，Figma 有些元件還沒更新）：
//   - 頁面上滿寬（預設）：和 AppButton 的 block 一樣，56px（--sheet-row-h）、圓角 28px、--corner-block-button
//   - inset：放在沒有照片時的照片框裡（24px 的框）。56px 的膠囊圓角 28 會比框還圓（《03》§2.3.1 規則 2），
//     所以這一顆是 48px、圓角 24（--radius-card-lg，和框一樣），寬度跟著文字
//
// 辨識中（busy）：--surface-muted 底、--text-muted 字，停用（照 Figma B）。文字由呼叫的地方換成「辨識中」。
//
// **白字在漸層上不到 4.5:1，是刻意的已知例外**（1.51～1.98:1；Roger 2026-12-10：AI 入口的識別色，以加粗補強可讀性；《03》§7）。

defineProps<{
  busy?: boolean
  /** 照片框裡的那一顆：48px、寬度跟著文字 */
  inset?: boolean
}>()
</script>

<template>
  <button
    type="button"
    class="photo-read-button"
    :class="inset ? 'photo-read-button--inset' : 'w-full'"
    :disabled="busy"
    :aria-busy="busy || undefined"
    :data-busy="busy || undefined"
  >
    <SparklesIcon />
    <span class="text-body-l font-bold"><slot /></span>
  </button>
</template>

<style scoped>
.photo-read-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: var(--sheet-row-h);
  padding: 0.5rem 1.25rem;
  border-radius: var(--radius-block-button);
  corner-shape: var(--corner-block-button);
  background: var(--ai-gradient);
  color: var(--on-ai);
  text-align: center;
}
.photo-read-button--inset {
  min-height: 48px;
  border-radius: var(--radius-card-lg);
}
.photo-read-button[data-busy] {
  background: var(--surface-muted);
  color: var(--text-muted);
}
</style>
