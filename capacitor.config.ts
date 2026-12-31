import type { CapacitorConfig } from '@capacitor/cli'

// iOS App 的外殼（2026-12-24）。這裡只有外殼的設定：頁面與功能都在共用的程式裡（nuxt.config.ts 的 isApp）。
// 網頁的檔案打包在 App 裡，**不要設 server.url**：那會變成直接載入網站。
const config: CapacitorConfig = {
  appId: 'tw.laeta.app',
  appName: 'Laeta',
  webDir: '.output-app/public',
}

export default config
