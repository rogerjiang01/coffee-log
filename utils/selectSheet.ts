// 選擇頁的規則（2026-12-20，《02》§10、《03》§4.30「選擇頁」）：豆子、器材、產國、處理法、品種、器材型號共用。
//
//   點一列        那一列變成已選。這時還沒算數（表單上的值不變）
//   再點已選的列  取消選取——只有選填的欄位可以；必填的（豆子、器材的型號）點了沒反應
//   ✓            確定並關掉，表單上的值換成已選的那一項。沒有改動也可以按（等於關掉）
//   ✕、返回鍵    關掉，這次的改動不算，不跳確認
//
// 元件只管畫面，這裡是唯一決定「點了之後已選的是哪一項」與「新增那張卡片出不出現」的地方（tests/unit/select-sheet.test.ts）。

/** 點了一列之後已選的值。required：必填，點已選的那一列不取消 */
export function toggleSelection<T>(current: T | null, picked: T, required: boolean): T | null {
  if (current === picked) return required ? current : null
  return picked
}

/**
 * 選擇頁這一次的暫時選擇：打開時從表單上的值開始，✓ 才回傳要寫回表單的值，✕ 什麼都不改（不呼叫 commit）。
 * commit 回 undefined 表示沒有改動（父層不必送 update）。
 * box：放暫時選擇的地方。元件傳 Vue 的 ref，畫面跟著已選的那一列變；沒給就是一般的物件（測試）
 */
export function createSelection<T>(initial: T | null, required: boolean, box: { value: T | null } = { value: initial }) {
  box.value = initial
  return {
    get value() { return box.value },
    pick(item: T) { box.value = toggleSelection(box.value, item, required) },
    /** ✓：要寫回表單的值；和打開時一樣是 undefined */
    commit(): { value: T | null } | undefined {
      return box.value === initial ? undefined : { value: box.value }
    },
  }
}

export type Selection<T> = ReturnType<typeof createSelection<T>>

/**
 * 搜尋找不到完全相符的時候，結果後面那張「＋ 新增『{打的字}』」出不出現。
 * creatable：這一種能不能新增（產國不能）；exactMatch：已經有名稱（或別名）完全相同的項目
 */
export function showCreateOption(query: string, creatable: boolean, exactMatch: boolean): boolean {
  return creatable && query.trim().length > 0 && !exactMatch
}

/** 「新增『…』」那張卡片上的字 */
export function createOptionLabel(query: string): string {
  return `新增「${query.trim()}」`
}
