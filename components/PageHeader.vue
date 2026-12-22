<script setup lang="ts">
// 頁面頂部（《03》§3）。三種畫面共用同一個結構，差別只在有沒有 ‹：
//
//   瀏覽型  標題                （總覽右側多一個人頭，放在 end）
//   檢視型  ‹                   （標題在內容裡，例如豆名；‹ 回上一頁，沒有上一頁回父層）
//   流程型  ‹ 標題
//
// **左側只放 ‹；右側放這一頁的主要動作，一頁最多一個**（2026-12-16 Roger 決定，取代「右側原則上是空的」）：
// 總覽的人頭（通往設定）、新增紀錄的碼錶膠囊（HeaderPill：「開始沖煮」與計時膠囊）、紀錄詳情的分享。
// 彼此用圖示或文字區分，不會長得一樣、讓人猜按下去會發生什麼（以前右上角同時放過導覽、編輯、取消，四種長得一樣）。
// 編輯與刪除在內容區。
//
// **按鈕固定浮在上方，標題跟著頁面捲**（2026-12-16，原本整個頁首跟頁面一起捲）：‹ 與右側的動作包在 HeaderFloat 裡，
// 固定在捲到頂端時原本的位置（安全區 + 40px，左右對齊內容欄；main.css 的 .page-header、.header-float__layer）；
// ‹ 在排版裡留著 44px 的空位，所以捲到頂端時的版面和以前完全一樣、標題不往左跑；右側不留位置（HeaderFloat 的註解），標題要短。
// **位置假設頁面的 main 是 pt-10／py-10**（頁首就在 main 的最上面）：用 PageHeader 而且有 ‹ 或右側動作的頁面都是，
// tests/unit/navigation-wiring.test.mjs 會擋。
// 有浮動按鈕時頂端加一層上緣漸層（HeaderFade，離開頂端之後才出現）；只有標題的頁面（紀錄、豆子、器材的列表）沒有按鈕、也沒有漸層。
// 主圖頁（結算頁、豆子詳情）不用 PageHeader，按鈕本來就固定，不加漸層（主圖本身就是頂端的背景）。
//
// 頁首的圖示按鈕一律是 44px 的圓（2026-11-27，main.css 的 .header-icon-button），外緣對齊頁面內距。‹ 和標題之間 12px

defineProps<{
  title?: string
  /** 有值就顯示 ‹ */
  back?: string
  backLabel?: '返回' | '離開'
  /** ‹ 離開不看上一頁，直接去 back（編輯頁找不到那一筆） */
  backDirect?: boolean
}>()

const slots = useSlots()
</script>

<template>
  <header class="page-header flex items-center gap-3" :style="{ minHeight: 'var(--touch-min)' }">
    <HeaderFade v-if="back || slots.end" />
    <HeaderFloat v-if="back" side="start">
      <BackButton :to="back" :label="backLabel ?? '返回'" :direct="backDirect" />
    </HeaderFloat>
    <h1 v-if="title" class="min-w-0 flex-1 truncate text-display-s font-medium">{{ title }}</h1>
    <div v-else class="flex-1" />
    <HeaderFloat v-if="slots.end" side="end">
      <slot name="end" />
    </HeaderFloat>
  </header>
</template>
