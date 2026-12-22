<script setup lang="ts">
// 只有 LAETA 的字標，沒有「The Brewing Handbook」（2026-12-22，忘記密碼頁的頁首）。做法同 BrandLogo：圖檔當遮罩、顏色由 token 填。
// 圖檔：public/brand/v1/laeta-wordmark.svg，從 laeta-logo.svg 取 id="LAETA" 那一組，外框貼齊字（195.06×41.62）。
</script>

<template>
  <span class="brand-wordmark" role="img" aria-label="Laeta" />
</template>

<style scoped>
.brand-wordmark {
  display: block;
  width: 112px;
  aspect-ratio: 195.0587 / 41.6214;
  background: var(--brand-mark);
  mask: url("/brand/v1/laeta-wordmark.svg") center / contain no-repeat;
  -webkit-mask: url("/brand/v1/laeta-wordmark.svg") center / contain no-repeat;
}
</style>
