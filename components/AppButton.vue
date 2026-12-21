<script setup lang="ts">
// 按鈕（《03》§4.18，Figma 的 Button）。
//
// 三種外觀：filled（主要動作）、outline（次要）、text（文字按鈕）。
// tone="danger" 是 Figma 沒有畫的：確認刪除（filled）與頁面上的刪除沿用同一個結構，只換顏色。
// 頁面上的刪除：在一疊按鈕裡是 text（紀錄詳情、豆子詳情）；單獨留在頁面最下面是滿寬的 outline（編輯器材，2026-12-21）。
// 確認對話框的危險確認鈕（danger 的 filled）是 16px Medium（2026-12-15，Figma 確認對話框 A 3816:3166）；其他按鈕照舊 400。
// tone="neutral"（2026-12-15）：中性色的 outline，--border-strong 外框、--text-muted 字。**只用在確認對話框（ConfirmDialog）的「取消」**
// （Figma 確認對話框 A）：取消不是主要動作，不該和右邊的危險確認鈕搶顏色。
//
// busy（Figma 的 sending）**不照 Figma 換成 green-400 底**：那上面的白字只有 3.78:1，
// 而《03》§2.1 明寫 green-400 不可配白字。底色維持不變、按鈕停用，
// 進行中由文字表達（「儲存中」），呼叫的地方自己換文字。
//
// 有 to 時渲染成連結，外觀相同。
//
// **滿寬（block）的實心與外框按鈕一律是膠囊形**（2026-11-19，《03》§4.18 的通則）：高度和沒有膠囊的表單列一樣是 56px
// （--sheet-row-h，2026-11-23 從 65px 改）、圓角是高度的一半（28px，--radius-block-button）、轉角 --corner-block-button（corner-shape，漸進增強）。
// 原本只有表單最下方的儲存按鈕是膠囊形（shape="pill"，2026-11-17），現在改成看「是不是滿寬」，那個 prop 拿掉了。
// 不是滿寬的按鈕維持 44px（觸控目標下限）、--radius-sm；文字按鈕沒有外框，滿寬也維持原樣。

const props = withDefaults(defineProps<{
  variant?: 'filled' | 'outline' | 'text'
  tone?: 'accent' | 'danger' | 'neutral'
  type?: 'button' | 'submit'
  /** 進行中：停用，外觀不變 */
  busy?: boolean
  disabled?: boolean
  /** 佔滿容器寬度。實心與外框的滿寬按鈕是膠囊形、56px（見檔頭） */
  block?: boolean
  to?: string
}>(), { variant: 'filled', tone: 'accent', type: 'button' })

const classes = computed(() => [
  'app-button',
  `app-button--${props.variant}`,
  props.tone === 'accent' ? '' : `app-button--${props.tone}`,
  props.block ? 'w-full' : '',
  props.block && props.variant !== 'text' ? 'app-button--block' : '',
])
</script>

<template>
  <NuxtLink v-if="to" :to="to" :class="classes">
    <slot />
  </NuxtLink>
  <button
    v-else
    :type="type"
    :disabled="disabled || busy"
    :aria-busy="busy || undefined"
    :data-busy="busy || undefined"
    :class="classes"
  >
    <slot />
  </button>
</template>

<style scoped>
.app-button {
  --button-line: calc(var(--text-heading-s) * var(--text-heading-s--line-height));
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  min-height: var(--touch-min);
  /* 上下內距固定（2026-11-26）：單行時剛好 44px（外框 1px 算在裡面），字換成兩行時上下照樣留這一段，不貼邊 */
  padding: calc((var(--touch-min) - var(--button-line) - 2px) / 2) 1.25rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-size: var(--text-heading-s);
  line-height: var(--text-heading-s--line-height);
  font-weight: 400;
  text-align: center;
  transition-property: background-color, border-color, color;
  transition-duration: var(--motion-duration);
  transition-timing-function: var(--motion-ease);
}

.app-button--filled {
  background: var(--accent);
  color: var(--on-accent);
}
.app-button--outline {
  border-color: var(--accent);
  color: var(--accent-text);
}
.app-button--text {
  color: var(--accent-text);
}

.app-button--danger.app-button--filled {
  background: var(--danger);
  color: var(--on-danger);
  /* 確認對話框的危險確認鈕：16px Medium（Noto Sans TC Medium，《03》§2.4 的 500 一律換字體） */
  font-weight: 500;
  font-family: var(--font-body-medium);
}
/* 中性色的 outline：只用在確認對話框的「取消」 */
.app-button--neutral.app-button--outline {
  border-color: var(--border-strong);
  color: var(--text-muted);
}
.app-button--danger.app-button--outline {
  border-color: var(--danger);
  color: var(--danger);
}
.app-button--danger.app-button--text {
  color: var(--danger);
}

/* 按下狀態（2026-12-15，《03》§4.29）：同色系深一階，不換色相。實心是底變深；外框與文字按鈕是字和框變深。
   原本只有實心有，而且一律換成 --accent-active：紅色的確認鈕按下會變綠。
   :active 在 iOS 要頁面上有 touchstart 的監聽才會套用（plugins/active-state.client.ts）。
   iOS 的點按高亮（半透明灰框）拿掉：有自己的按下狀態，兩個疊在一起只會髒 */
.app-button {
  -webkit-tap-highlight-color: transparent;
}
.app-button--filled:active:not(:disabled) {
  background: var(--accent-active);
}
.app-button--outline:active:not(:disabled) {
  border-color: var(--accent-active);
  color: var(--accent-text-active);
}
.app-button--text:active:not(:disabled) {
  color: var(--accent-text-active);
}
.app-button--danger.app-button--filled:active:not(:disabled) {
  background: var(--danger-active);
}
.app-button--danger.app-button--outline:active:not(:disabled) {
  border-color: var(--danger-active);
  color: var(--danger-active);
}
.app-button--danger.app-button--text:active:not(:disabled) {
  color: var(--danger-active);
}
.app-button--neutral.app-button--outline:active:not(:disabled) {
  border-color: var(--border-strong-active);
  color: var(--text-muted-active);
}

/* 滿寬的實心與外框按鈕：和沒有膠囊的表單列同高（--sheet-row-h，56px）、圓角是高度的一半（28px），
   轉角 superellipse（tokens.css 的 --corner-block-button，漸進增強）。2026-11-19 從「只有儲存按鈕」改成通則 */
.app-button--block {
  min-height: var(--sheet-row-h);
  padding-block: calc((var(--sheet-row-h) - var(--button-line) - 2px) / 2);
  border-radius: var(--radius-block-button);
  corner-shape: var(--corner-block-button);
}

/* 停用（不是進行中）：Figma 的 disabled。進行中的按鈕外觀不變。 */
.app-button:disabled:not([data-busy]) {
  color: var(--text-placeholder);
}
.app-button--filled:disabled:not([data-busy]) {
  background: var(--control-inactive);
}
.app-button--outline:disabled:not([data-busy]) {
  border-color: var(--control-inactive);
}
</style>
