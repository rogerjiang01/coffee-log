/**
 * 表單自動暫存（《02-功能規格》§6）。
 *
 * 還原分成兩種，依離開多久決定——技術上無法區分「重整」與「隔天回來」，
 * 但離開時長是使用者意圖的合理代理指標：
 *
 *   30 分鐘內   直接填入，頂部 sticky 橫幅告知並提供「全部清除」。
 *               沒有東西需要使用者決定，不該擋畫面。填入後立刻恢復寫入。
 *   超過 30 分鐘 用 overlay 問。這時使用者很可能是要記新的一杯，
 *               直接填入舊資料會讓他得先刪一輪才能開始。
 *
 * 離開頁面前不攔截確認——有自動暫存就不需要用對話框打斷使用者。
 */
export function useFormDraft<T>(key: string, options: {
  /** 目前的表單狀態，必須讀取響應式資料 */
  read: () => T
  /** 把資料寫回表單 */
  restore: (data: T) => void
  /** 把表單還原成初始狀態，供「全部清除」使用 */
  reset?: () => void
  /**
   * 表單的初始狀態。沒給就用掛載當下 read() 的結果。
   *
   * 初始狀態在掛載之後才確定時要給：沖煮表單帶入的常用器材要等器材清單讀回來，
   * 而它屬於初始狀態、不算使用者的改動（《03》§4.11）。每次比對都現算，
   * 所以清單讀到之後，「只有常用器材」的表單就是沒動過的表單，不寫入暫存。
   */
  initial?: () => T
  /** 還原前的處理，例如把指向已刪除資料的 id 清掉 */
  sanitize?: (data: T) => Promise<T> | T
  /** 暫存被清掉時（儲存成功、重新開始、全部清除）。放在 localStorage 以外的東西（照片）跟著清 */
  onClear?: () => void
  /**
   * 判斷「有沒有改過」時只看這部分。預設看整份。
   *
   * 沖煮表單的耗時跟著暫存一起走（《02》§6），但它不是使用者填的內容：
   * 打了字又刪回空白時，內容與初始狀態相同、秒數卻不同，
   * 少了這個過濾就會對著一張空表單顯示「未儲存的內容已恢復」。
   */
  identity?: (value: T) => unknown
}) {
  /** overlay 模式：等使用者決定 */
  const pending = ref<T | null>(null)
  /** 橫幅模式：已經填入，只是告知 */
  const recovered = ref(false)

  /** 暫存狀態指示（儲存按鈕下方）。第一次有變動之前是 null，不顯示 */
  const status = ref<DraftSaveStatus>(null)

  /** 這次是不是接續上次的暫存。null ＝ 還不知道：正在等使用者決定要不要接著填（brew_form_events 用，《01》§9.3） */
  const resumed = ref<boolean | null>(null)

  const armed = ref(false)
  let mountedState: string | null = null

  /** 拿來比對「與初始狀態相同嗎」的字串 */
  const fingerprint = (value: T) =>
    JSON.stringify(options.identity ? options.identity(value) : value)

  /** 初始狀態的指紋。有給 initial 就現算，否則是掛載當下的樣子 */
  const baseline = () => (options.initial ? fingerprint(options.initial()) : mountedState)

  const writer = createDraftWriter<T>({
    write: (value) => {
      try {
        localStorage.setItem(key, packDraft(value))
        return true
      }
      catch {
        // 私密瀏覽或容量已滿。暫存是安全網，不該因為存不了就中斷填寫；
        // 但也不能顯示「已暫存」，狀態指示會收起來。
        return false
      }
    },
    onStatus: (next) => { status.value = next },
  })

  function clear() {
    writer.cancel()
    recovered.value = false
    try {
      localStorage.removeItem(key)
    }
    catch {}
    options.onClear?.()
  }

  async function applyDraft(data: T) {
    // sanitize 會去資料庫確認暫存裡的對象還在不在，那是網路操作。
    // 失敗時退回「照原樣填入」而不是整個放棄——內容是使用者自己打的，
    // 比起因為連不上就丟掉，寧可填進去讓他自己看。
    let cleaned = data
    try {
      cleaned = options.sanitize ? await options.sanitize(data) : data
    }
    catch (e) {
      console.warn('[draft] 暫存內容的參照檢查失敗，直接填入未檢查的內容', e)
    }
    options.restore(cleaned)
  }

  onMounted(async () => {
    mountedState = fingerprint(options.read())

    let envelope: { savedAt: number, data: T } | null = null
    try {
      envelope = unpackDraftEnvelope<T>(localStorage.getItem(key))
    }
    catch {}

    if (!envelope) {
      resumed.value = false
      armed.value = true
      return
    }
    // 與初始狀態相同的暫存沒有還原價值
    if (fingerprint(envelope.data) === baseline()) {
      clear()
      resumed.value = false
      armed.value = true
      return
    }

    if (draftAge(envelope.savedAt) === 'recent') {
      resumed.value = true
      // 直接填入。**不捲動頁面**——使用者原本在哪個位置是他的位置。
      await applyDraft(envelope.data)
      recovered.value = true
      // 內容已經在表單上，繼續填的東西應該被保護，立刻恢復寫入
      armed.value = true
    }
    else {
      pending.value = envelope.data
      armed.value = true
    }
  })

  // 離開頁面時把還沒寫的那一筆寫進去（createDraftWriter.flush）。
  // 儲存成功或清除時 clear() 已經先 cancel 過，這裡不會把它寫回來。
  onBeforeUnmount(() => {
    writer.flush()
  })

  watch(options.read, (value) => {
    // overlay 還開著時不寫入，否則空白表單會蓋掉那筆暫存。
    // 橫幅模式不受此限——內容已經填進去了。
    if (!armed.value || pending.value !== null) return
    // 沒動過的空白表單不值得存，存了下次進來就會被問一次
    if (fingerprint(value) === baseline()) return
    writer.schedule(value)
  }, { deep: true })

  /** overlay：接著填 */
  async function accept() {
    const data = pending.value
    pending.value = null
    if (data === null) return
    resumed.value = true
    await applyDraft(data)
  }

  /** overlay：重新開始 */
  function discard() {
    pending.value = null
    resumed.value = false
    clear()
  }

  /** 橫幅：全部清除。把表單退回初始狀態並丟掉暫存。 */
  function clearAll() {
    options.reset?.()
    resumed.value = false
    clear()
  }

  return { pending, recovered, resumed, status, accept, discard, clearAll, clear }
}
