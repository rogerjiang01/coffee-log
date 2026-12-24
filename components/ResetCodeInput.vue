<script setup lang="ts">
// 驗證碼的輸入框（2026-12-22，《03》§6.1「忘記密碼頁」；Figma 3883:5380、3883:5415）：一個膠囊，裡面 6 格。
//
// **實際上只有一個 <input>**，六格只是顯示：貼上、信件的自動填入、螢幕閱讀器都把它當成一個欄位。
// 輸入框鋪滿整個膠囊、字與游標透明，疊在六格上面，所以點哪裡都能輸入、長按照樣叫得出「貼上」。
// 畫出來的游標永遠在下一個空位，真正的游標也要一直在最後面：往左移的按鍵擋掉，點完搬回最後面。
//
// busy（驗證中）時不收輸入，但**不設 disabled、readonly**：焦點與手機的鍵盤要留著，驗證失敗可以直接重打。

const props = defineProps<{ busy?: boolean, invalid?: boolean, describedby?: string }>()
const model = defineModel<string>({ required: true })
/** 填滿 6 位（這一次輸入讓它變滿的時候才發，重複貼同一組不會） */
const emit = defineEmits<{ complete: [] }>()

const input = ref<HTMLInputElement | null>(null)
const focused = ref(false)
defineExpose({ focus: () => input.value?.focus() })

function onInput(event: Event) {
  // 注音等輸入法還在組字時不動它，組完會再來一次（compositionend）
  if ((event as InputEvent).isComposing) return
  const el = event.target as HTMLInputElement
  const cleaned = props.busy ? model.value : cleanResetCode(el.value)
  // 直接改回輸入框：整理完的值可能和上一次一樣（6 位之後再打一個字），Vue 不會重畫，框裡會留著多打的字
  if (cleaned !== el.value) el.value = cleaned
  if (cleaned === model.value) return
  model.value = cleaned
  if (cleaned.length === RESET_CODE_LENGTH) emit('complete')
}

function caretToLast() {
  const el = input.value
  if (el && el.selectionStart === el.selectionEnd) el.setSelectionRange(el.value.length, el.value.length)
}
</script>

<template>
  <div class="code-input">
    <div class="code-input__cells" aria-hidden="true">
      <span v-for="i in RESET_CODE_LENGTH" :key="i" class="code-input__cell text-display-s font-medium">
        <template v-if="model[i - 1]">{{ model[i - 1] }}</template>
        <span v-else-if="focused && i === model.length + 1" class="code-input__caret" />
        <span v-else class="code-input__empty" />
      </span>
    </div>
    <input
      ref="input"
      :value="model"
      class="code-input__field"
      type="text"
      inputmode="numeric"
      autocomplete="one-time-code"
      autocapitalize="off"
      spellcheck="false"
      aria-label="驗證碼"
      :aria-invalid="invalid || undefined"
      :aria-describedby="describedby"
      @input="onInput"
      @compositionend="onInput"
      @keydown.left.prevent
      @keydown.up.prevent
      @keydown.home.prevent
      @click="caretToLast"
      @focus="focused = true"
      @blur="focused = false"
    >
  </div>
</template>

<style scoped>
.code-input {
  position: relative;
  height: var(--sheet-row-h);
  overflow: hidden;
  border-radius: var(--radius-card-pill);
  corner-shape: var(--corner-card-pill);
  background: var(--surface);
  box-shadow: var(--shadow-light);
}
.code-input__cells {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  gap: 16px;
}
.code-input__cell {
  display: flex;
  width: 24px;
  height: 32px;
  align-items: center;
  justify-content: center;
  color: var(--text);
}
.code-input__empty {
  width: 16px;
  height: 2px;
  border-radius: 1px;
  background: var(--text-placeholder);
}
.code-input__caret {
  width: 2px;
  height: 24px;
  background: var(--accent-text);
}
/* 16px 以上：再小的話 iOS 取得焦點時會放大頁面 */
.code-input__field {
  position: absolute;
  inset: 0;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: center;
  font-size: var(--text-heading-s);
  color: transparent;
  -webkit-text-fill-color: transparent;
  caret-color: transparent;
}
.code-input__field:focus,
.code-input__field:focus-visible {
  outline: none;
}
.code-input__field::selection {
  background: transparent;
}
/* 自動填入時瀏覽器會塗一層底色，蓋在六格上面會看不到數字。底色改不掉，只能讓它永遠過渡不到 */
.code-input__field:-webkit-autofill {
  transition: background-color 0s linear 99999s;
}
</style>
