// 使用者第一次改動表單（brew_form_events 的 input，《01》§9.3）。
//
// 值變了不等於使用者改的：帶入常用器材、還原暫存、全部清除都是程式把值寫回表單。
// 做法是記住「程式最後一次寫完之後的樣子」，和它不同才算使用者改的——程式寫的那幾處都包在 bySystem 裡。
// 比內容而不是聽輸入事件：選擇頁、碼錶的「填入紀錄」都不會產生 input 事件，但它們是使用者改的；
// 反過來，在選擇頁裡搜尋會有 input 事件，但沒有改到任何欄位。
//
// 只回報一次，回報之後就不再看。

import { watch } from 'vue'

export function watchFirstEdit(read: () => unknown, onEdit: () => void) {
  const content = () => JSON.stringify(read())
  let settled = content()

  const stop = watch(content, (now) => {
    if (now === settled) return
    stop()
    onEdit()
  })

  /** 程式把值寫進表單。期間的變動不算使用者改的 */
  function bySystem(fn: () => void) {
    fn()
    settled = content()
  }

  return { bySystem }
}
