// App 版的登入狀態存在裝置的安全儲存區（iOS 的 Keychain，2026-12-24）。
//
// supabase-js 可以換掉它存登入狀態的地方，只要給三個方法（getItem／setItem／removeItem）。
// 不留在 localStorage：iOS 空間不足時可能清掉 App 裡的網頁資料，那會讓人莫名其妙被登出；Keychain 也有加密。
//
// 讀寫失敗不丟出去：讀不到就當作沒登入（到登入頁），寫不進去就只有這一次開著的期間有效。
// 丟出去的話 App 會停在開場的底色，什麼都不能做。錯誤印在 console，**不印內容**——那是登入憑證。
//
// 這裡不碰 Capacitor，儲存區由呼叫端注入，才能在 Node 裡測（tests/unit/app-shell.test.mjs）。

export interface AuthStorage {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}

export function createAuthStorage(
  backend: AuthStorage,
  report: (action: string, error: unknown) => void = (action, error) =>
    console.error(`登入狀態${action}失敗`, (error as { message?: string } | null)?.message ?? ''),
): AuthStorage {
  const guard = async <T>(action: string, run: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await run()
    }
    catch (error) {
      report(action, error)
      return fallback
    }
  }
  return {
    getItem: key => guard('讀取', () => backend.getItem(key), null),
    setItem: (key, value) => guard('儲存', () => backend.setItem(key, value), undefined),
    removeItem: key => guard('刪除', () => backend.removeItem(key), undefined),
  }
}
