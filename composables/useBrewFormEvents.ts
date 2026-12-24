// 新增紀錄的過程：打開、第一次改動、存成功（brew_form_events，《01》§9.3）。
//
// 和 useBrewSaveEvent 同一個原則：只記原始事件，怎麼算「放棄」留到查詢時；寫不進去就算了，
// 不顯示錯誤、不重試、不影響表單與儲存，只在開發模式印出來。
//
// open 與 input **呼叫端不要 await**：表單不等它。save 要 await（和 saveEvent.record 一起送），理由見 useBrewSaveEvent。

export type BrewFormEvent = 'open' | 'input' | 'save'

export function useBrewFormEvents(entry: BrewSaveEntry | null) {
  const supabase = useSupabaseClient()
  const userId = useCurrentUserId()

  /** 這一次打開頁面的 id。第一次記的時候才產生：頁面的 setup 在伺服器也會跑一次 */
  let formId: string | null = null

  /** @param resumed 這次是不是接續上次的暫存，不知道就 null */
  async function record(event: BrewFormEvent, resumed: boolean | null): Promise<void> {
    // 認不出入口就不記，編輯頁不記
    if (!userId.value || !entry || entry === 'edit') return
    try {
      // randomUUID 只有 https 與 localhost 有；用區網 IP 開發時會丟錯，那時不記
      formId ??= crypto.randomUUID()
      // 不可以接 .select()：這張表沒有給 authenticated select 權限
      const { error } = await supabase.from('brew_form_events').insert({
        user_id: userId.value,
        form_id: formId,
        entry,
        resumed,
        event,
      } as never)
      if (error && import.meta.dev) console.warn('[form-events] 沒記到', event, error)
    }
    catch (e) {
      if (import.meta.dev) console.warn('[form-events] 沒記到', event, e)
    }
  }

  return { record }
}
