<script setup lang="ts">
// 選擇頁的動作卡片（2026-12-20，《03》§4.30）：「＋ 新增豆子」「＋ 新增磨豆機」「＋ 新增「{打的字}」」。
// 只有一列的膠囊卡片（FormCard pill，56、28），文字與 ＋ 是 --accent-text，靠左。
// 按下時整列變深（data-press="row"，卡片的 overflow-hidden 裁成膠囊形）。

defineProps<{ label: string }>()
const emit = defineEmits<{ click: [] }>()
</script>

<template>
  <FormCard pill>
    <FormRow>
      <button type="button" class="sheet-row select-sheet-action" data-press="row" @click="emit('click')">
        <svg
          width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" class="shrink-0"
          fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"
        >
          <path d="M5 12h14" />
          <path d="M12 5v14" />
        </svg>
        <span class="min-w-0 flex-1 truncate">{{ label }}</span>
      </button>
    </FormRow>
  </FormCard>
</template>

<style scoped>
.select-sheet-action {
  width: 100%;
  gap: 0.5rem;
  justify-content: flex-start;
  text-align: left;
  font-size: var(--text-heading-m);
  line-height: var(--text-heading-m--line-height);
  color: var(--accent-text);
}
</style>
