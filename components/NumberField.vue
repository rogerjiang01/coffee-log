<script setup lang="ts">
// 數值輸入（《03-介面規範》§4.1）。放在表單列的右側：數字靠右、沒有框，單位接在後面。
//
// 用 type="text" + inputmode="decimal" 而不是 type="number"：
// 規範要求移除上下箭頭（手機上是誤觸來源），而 type=number 的箭頭
// 各家瀏覽器要用不同的偽元素才藏得掉，直接不用它更乾淨。
//
// 空的時候提示字是「選填」（和下拉列一致，2026-11-16）；必填的欄位由外面傳「輸入＋欄位名」。
// **取得焦點時游標一律放在最後面**（v-caret-end，2026-12-15，utils/caret.ts）：輸入框佔滿整列、數字靠右，
// 點在數字左邊的留白時瀏覽器會把游標放在最前面，iPhone 的數字鍵盤只有往回刪。
// 單位顯示在數字右側，不用 placeholder 表達單位。顏色是 --text-muted：
// 單位帶有必要資訊，要 4.5:1（Figma 綁的 --text-placeholder 只有 2.45:1）。

const props = withDefaults(defineProps<{
  modelValue: number | null
  unit?: string
  integer?: boolean
  placeholder?: string
  ariaLabel?: string
  id?: string
}>(), { integer: false, placeholder: '選填' })

const emit = defineEmits<{ 'update:modelValue': [number | null] }>()

// 保留使用者正在打的原字串，否則打「12.」會被立刻正規化掉
const draft = ref(props.modelValue === null ? '' : String(props.modelValue))

watch(() => props.modelValue, (value) => {
  const asNumber = draft.value === '' ? null : Number(draft.value)
  if (value !== asNumber) draft.value = value === null ? '' : String(value)
})

function onInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const cleaned = props.integer ? raw.replace(/[^\d-]/g, '') : raw.replace(/[^\d.-]/g, '')
  draft.value = cleaned

  if (cleaned === '' || cleaned === '-' || cleaned === '.') {
    emit('update:modelValue', null)
    return
  }
  const parsed = Number(cleaned)
  emit('update:modelValue', Number.isNaN(parsed) ? null : parsed)
}
</script>

<template>
  <div class="flex min-w-0 flex-1 items-center justify-end gap-1">
    <input
      :id="id"
      :value="draft"
      type="text"
      inputmode="decimal"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      class="sheet-input tabular-nums"
      v-caret-end
      @input="onInput"
    >
    <!-- 單位也能點：有 id 時是這個欄位的 label（點了取得焦點、游標在最後面，2026-12-15） -->
    <label v-if="unit && id" :for="id" class="sheet-unit">{{ unit }}</label>
    <span v-else-if="unit" class="sheet-unit">{{ unit }}</span>
  </div>
</template>
