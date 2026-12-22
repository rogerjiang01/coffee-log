<script setup lang="ts">
// 忘記密碼頁的版面（2026-12-22，《03》§6.1「忘記密碼頁」；Figma 3883:5342、3883:5367、3883:5401、3883:5436，綠底模式）。
// 登入、註冊頁用 AuthShell，兩個不共用：這一頁鍵盤打開時，要填的和要看的都要在鍵盤上方，所以內容從最上面開始排、首圖移到底部。
//
// 由下到上：首圖（和登入頁同一組、同一個裁切：鋪滿整個畫面、置中，上面一層 10% 的黑）→ 內容（不透明的 --bg）與它下面的淡出。
// **首圖只從內容下方的剩餘空間露出來**：淡出那一塊是 flex: 1，不是固定的百分比。內容變長、畫面變矮時圖自然變少，
// 文字與按鈕底下永遠是純 --bg。
//
// 頁首一列 44px，上緣在安全區 + --header-top：左邊是 ‹（#back，沒有就空著），正中央是字標。
// 不用 PageHeader：這一頁不捲動，‹ 不需要固定浮在上面，也沒有上緣漸層。

const { cover } = useSplash()
</script>

<template>
  <main class="auth-step">
    <img :src="coverUrl(cover)" alt="" class="auth-step__cover">
    <div class="auth-step__scrim" />

    <div class="auth-step__body">
      <div class="auth-step__column">
        <header class="page-header auth-step__header">
          <slot name="back" />
          <BrandWordmark class="auth-step__mark" />
        </header>
        <div class="auth-step__content">
          <slot />
        </div>
      </div>
    </div>
    <div class="auth-step__fade" />
  </main>
</template>

<style scoped>
/* 鋪滿安全區的做法同 AuthShell：抵銷 body 的 padding，內容再自己往內縮 */
.auth-step {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  margin: calc(-1 * env(safe-area-inset-top)) calc(-1 * env(safe-area-inset-right)) 0 calc(-1 * env(safe-area-inset-left));
  overflow: hidden;
  background: var(--bg);
}
.auth-step__cover {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.auth-step__scrim {
  position: absolute;
  inset: 0;
  background: var(--splash-scrim);
}
.auth-step__body {
  position: relative;
  z-index: 1;
  /* 往下多蓋 1px：高度有小數時，和淡出的交界才不會露出一條線 */
  margin-bottom: -1px;
  padding-bottom: 1px;
  background: var(--bg);
  padding-inline:
    calc(var(--form-gutter) + env(safe-area-inset-left))
    calc(var(--form-gutter) + env(safe-area-inset-right));
}
.auth-step__column {
  max-width: var(--content-max-narrow);
  margin-inline: auto;
}
/* --header-top 來自 .page-header（main.css），和其他頁面的 ‹ 同一個高度 */
.auth-step__header {
  position: relative;
  box-sizing: content-box;
  height: var(--touch-min);
  padding-top: calc(env(safe-area-inset-top) + var(--header-top));
}
.auth-step__mark {
  position: absolute;
  bottom: calc(var(--touch-min) / 2);
  left: 50%;
  translate: -50% 50%;
}
.auth-step__content {
  padding-top: 32px;
}
/* 首圖上緣的淡出：從內容底部的 --bg 漸漸變透明。
   透明的那一端是 --bg 自己的零透明度，不是 transparent（那是透明的黑，中段會發灰） */
.auth-step__fade {
  position: relative;
  flex: 1;
  background: linear-gradient(
    to bottom,
    var(--bg) 0%,
    color-mix(in srgb, var(--bg) 93%, transparent) 17%,
    color-mix(in srgb, var(--bg) 66%, transparent) 38%,
    color-mix(in srgb, var(--bg) 28%, transparent) 63%,
    color-mix(in srgb, var(--bg) 0%, transparent) 92%
  );
}
/* 很矮的畫面（手機橫放）：剩下的空間不夠淡出，不放圖 */
@media (max-height: 480px) {
  .auth-step__cover,
  .auth-step__scrim {
    display: none;
  }
}
</style>
