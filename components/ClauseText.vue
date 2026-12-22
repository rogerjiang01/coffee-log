<script setup lang="ts">
// 對話框的內文：只在標點後面換行（2026-12-15，《03》§4.8「內文的換行」，utils/clauseBreak.ts）。
// 每一段是一個 inline-block：放得下就照常排，放不下就整段換到下一行；一段比整行還長時才在段裡換行。
// 用在確認對話框、暫存詢問的內文與目標對話框的錯誤訊息。標題不用（標題照舊 text-balance）。

const props = defineProps<{ text: string }>()
const segments = computed(() => clauseSegments(props.text))
</script>

<template>
  <span><span v-for="(segment, i) in segments" :key="i" class="clause-segment">{{ segment }}</span></span>
</template>

<style scoped>
.clause-segment {
  display: inline-block;
  max-width: 100%;
}
</style>
