<script setup lang="ts">
// 頁首固定浮在上方的按鈕（2026-12-16，《03》§3「頁首」）：PageHeader 與全螢幕浮層的標題列共用。
//
// 按鈕本身固定在畫面上（main.css 的 .header-float__layer，位置是捲到頂端時頁首原本的位置）。
//   start（‹）  排版裡留一個 44px 的空位（.header-float）：‹ 移出排版之後，標題左邊照樣空出原本的位置、不往左跑
//   end（右側）  排版裡不留位置（.header-float--end 是 display: contents）。新增紀錄的碼錶膠囊從 2026-12-14 起就是這樣
//               （固定、不佔位置），留位置的話 320 寬時「新增紀錄」會被截成「新增…」；總覽的「總覽」很短，留不留看起來一樣。
//               所以標題要短，不能長到伸進右側按鈕底下
// 按鈕留在 DOM 原本的位置（只是畫在固定的層上），鍵盤順序與螢幕閱讀器的順序不變。

defineProps<{
  side: 'start' | 'end'
}>()
</script>

<template>
  <div class="header-float" :class="`header-float--${side}`">
    <div class="header-float__layer" :class="`header-float__layer--${side}`">
      <slot />
    </div>
  </div>
</template>
