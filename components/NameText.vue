<script setup lang="ts">
// 使用者自己取的名稱（沖煮手法、器材），照名稱的斷行規則排（2026-12-10，《03》§4.7「名稱的斷行」，utils/nameBreak.ts）。
//
// 每一段是一個 inline-block：放得下就照常排，放不下就整段換到下一行；一段比整行還寬時才在段裡換行。
// lead：放在第一段的最前面、和第一段不拆開的東西（比較區的「→」：箭頭一律跟著後面的值，不會自己一行）。
// 只用在會換行的地方；一行、放不下就截斷的（器材列表、器材選擇器、表單的膠囊）不用它。

const props = defineProps<{ name: string }>()
const segments = computed(() => nameSegments(props.name))
</script>

<template>
  <span class="name-text"><template v-for="(segment, i) in segments" :key="i">{{ i ? ' ' : '' }}<span class="name-segment"><slot v-if="i === 0" name="lead" />{{ segment }}</span></template></span>
</template>

<style scoped>
/* 段裡不從中文詞、英文字中間斷；整段一行都放不下、又沒有空格可斷時才從中間斷，不撐出卡片 */
.name-text {
  word-break: keep-all;
  overflow-wrap: anywhere;
}
.name-segment {
  display: inline-block;
  max-width: 100%;
}
</style>
