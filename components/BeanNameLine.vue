<script setup lang="ts">
// 只有一行空間時的豆名＋咖啡店名（《03》§4.5.3 的寫法 C，2026-12-11）：紀錄卡片、總覽的上週最高分。
//
// 豆名後面隔一段間距接店名，店名用次要文字色（--text-muted）、字級跟著外層。不用中間點（《03》§1）。
// 放不下時的順序：
//   1. 先截店名（店名尾端加刪節號）
//   2. 豆名本身就太長、旁邊連店名的最小寬度（3em，約兩個字加刪節號）都留不下時：豆名加刪節號，**店名不顯示**
// 做法：一行高、超出就裁掉的 flex-wrap。店名的寬度從 0 起算、最少 3em，排不進第一行就換到第二行，被這一行的高度裁掉
// （pnpm shots 的溢出檢查認得 data-wrap-clip，不把它算成被裁掉的內容，scripts/shots/inspect.mjs）。
// 換到第二行的店名只是看不到，螢幕閱讀器照樣唸：豆名在前、店名在後，和豆子列表的唸法一樣（「豆名，店名」的順序）。
// 沒有店名時只有豆名，不留空位、不寫「未填」。

defineProps<{
  name: string
  roaster?: string | null
}>()
</script>

<template>
  <span class="bean-name-line" data-wrap-clip>
    <span class="bean-name-line__name">{{ name }}</span>
    <span v-if="roaster?.trim()" class="bean-name-line__roaster">{{ roaster.trim() }}</span>
  </span>
</template>

<style scoped>
.bean-name-line {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  column-gap: 0.5em;
  height: 1lh;
  overflow: hidden;
}
.bean-name-line__name,
.bean-name-line__roaster {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bean-name-line__name {
  flex: 0 1 auto;
  max-width: 100%;
}
.bean-name-line__roaster {
  flex: 1 1 0%;
  min-width: 3em;
  font-weight: 400;
  color: var(--text-muted);
}
</style>
