// 第一次新增紀錄的提示（《02》§9「第一次新增紀錄的提示」，2026-12-24）。
//
// 只在帳號還沒有任何自己的紀錄時顯示（範例不算）。難的是**不能讓表單先出現、再被提示往下推**，
// 所以表單出現之前就要有答案：
//   - 總覽、結算頁查過的統計還在記憶體裡：直接看它，不用等。從總覽按新增都走這裡
//   - 沒有的話查一次，表單的骨架多留到答案回來。最多等 FIRST_BREW_WAIT_MS，超過就當作不顯示
// 查詢失敗、逾時都是不顯示：這只是一句說明，不能擋住表單。

export const FIRST_BREW_HINT = '第一次填寫需要較長時間。豆子與器材只需新增一次，之後可直接選擇。'
export const FIRST_BREW_WAIT_MS = 1000

/**
 * @param known 記憶體裡的統計（已排除範例），沒有就是 null
 * @param count 查自己的紀錄有幾筆（查到 1 筆就夠）。失敗時丟錯或回 null
 */
export async function isFirstBrew(
  known: readonly unknown[] | null,
  count: () => Promise<number | null>,
  waitMs = FIRST_BREW_WAIT_MS,
): Promise<boolean> {
  if (known) return known.length === 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => { timer = setTimeout(resolve, waitMs, null) })
  try {
    return await Promise.race([count(), late]) === 0
  }
  catch {
    return false
  }
  finally {
    clearTimeout(timer)
  }
}
