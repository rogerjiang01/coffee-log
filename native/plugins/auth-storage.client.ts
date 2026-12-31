// 把登入狀態的存放換成裝置的安全儲存區。只有 App 版會載入（nuxt.config.ts 的 plugins）。
//
// @nuxtjs/supabase 建立連線時會把 runtimeConfig 的 clientOptions 交給 supabase-js。設定檔裡放不了函式，
// 所以在它之前（order 比它的 enforce: 'pre' 更早）從這裡填進去，不必改寫模組的程式。

import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage'
import { createAuthStorage } from '../authStorage'

export default defineNuxtPlugin(async () => {
  // 只留在這台裝置：備份還原到另一支手機時不帶過去，兩支手機共用同一份登入憑證會互相把對方登出。
  // 第一次解鎖之後就讀得到：換發憑證的當下剛好鎖上螢幕，也寫得進去
  await SecureStorage.setDefaultKeychainAccess(KeychainAccess.afterFirstUnlockThisDeviceOnly)

  const { supabase } = useRuntimeConfig().public
  supabase.clientOptions = { auth: { storage: createAuthStorage(SecureStorage) } } as typeof supabase.clientOptions
})
