<script setup lang="ts" generic="T extends string">
// 分段切換（Figma 的 Segmented Control，節點 3747:2565；《03》§4.27，2026-12-11）。
//
// 兩個（或少數幾個）互斥的選項，用在**會改變下方內容的模式切換**：豆子表單的「單品／配方」。
// 不是篩選、不是分頁：切換的是同一份資料要用哪一種方式填。
//
// 外觀照 Figma：
//   軌道        --control-inactive，內距 4px，圓角全圓
//   選中的那一格  --surface 底＋--shadow-light＋Medium 字（浮起來）
//   沒選的那一格  沒有底，Regular 字
//   字級        Heading M（18／26），兩格等寬
// 每一格 36px 高，加上軌道上下各 4px，**整條 44px**：可點範圍至少 44px（《03》§7）。
// 圓角：軌道是高度的一半（22），選中的那一格 22 − 4 ＝ 18，同心（《03》§2.3.1）。
// 轉角形狀沿用開關的 token（--corner-toggle，superellipse 1.1）：同一類的控制項，不另開一個 token。
//
// 輔助技術：radiogroup ＋ radio（aria-checked），讀得出「單品，選項按鈕，已選取，1／2」。
// 鍵盤照單選群組的慣例：整組一個 Tab 停駐點，方向鍵移動並選取（useRadioKeys）。
// 和星等不同，**一定有一個是選中的**：再點一次已選的那格不會清掉。

const props = defineProps<{
  modelValue: T
  options: readonly { value: T, label: string }[]
  /** 群組的名稱（螢幕閱讀器唸的）。畫面上沒有標籤 */
  label: string
}>()
const emit = defineEmits<{ 'update:modelValue': [T] }>()

const indexes = computed(() => props.options.map((_, i) => i))
const current = computed(() => props.options.findIndex(o => o.value === props.modelValue))
const keys = useRadioKeys([0, 1, 2, 3, 4, 5, 6, 7].slice(0, props.options.length))

function pick(value: T) {
  if (value !== props.modelValue) emit('update:modelValue', value)
}

function onKeydown(event: KeyboardEvent) {
  const next = keys.onKeydown(event, current.value < 0 ? null : current.value)
  if (next !== null) pick(props.options[next]!.value)
}
</script>

<template>
  <div class="segmented corner-toggle" role="radiogroup" :aria-label="label" @keydown="onKeydown">
    <button
      v-for="(option, i) in options"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="option.value === modelValue"
      :tabindex="keys.tabindex(indexes[i]!, current < 0 ? null : current)"
      class="segmented__item corner-toggle text-heading-m"
      :class="{ 'segmented__item--on font-medium': option.value === modelValue }"
      @click="pick(option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  display: flex;
  padding: 4px;
  border-radius: 22px;
  background: var(--control-inactive);
}
.segmented__item {
  flex: 1 1 0;
  min-width: 0;
  min-height: 36px;
  padding: 0 8px;
  border-radius: 18px;
  color: var(--text);
  transition: background var(--motion-duration) var(--motion-ease), box-shadow var(--motion-duration) var(--motion-ease);
}
.segmented__item--on {
  background: var(--surface);
  box-shadow: var(--shadow-light);
}
</style>
