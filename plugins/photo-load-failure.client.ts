// 畫面上的豆袋照片載入失敗時，丟掉裝置上的那個簽名網址（utils/photoLoadFailure.ts）。
//
// 監聽整個 document，而不是每個 <img> 各接一次：縮圖散在好幾個元件，主圖有四張，漏接一張不會有任何徵兆。
// img 的 error 不冒泡，但 capture 階段收得到。不在文件裡的 new Image()（背景先載圖、PhotoZoom 預先載的原圖）
// 這裡收不到，由它們自己呼叫 reportPhotoFailure。
// 不是豆袋照片的圖（首圖、分享頁、Blob 預覽）不在快取裡，reportPhotoFailure 會直接略過。

export default defineNuxtPlugin(() => {
  document.addEventListener('error', (event) => {
    const img = event.target
    if (img instanceof HTMLImageElement && img.src) void reportPhotoFailure(img.src)
  }, true)
})
