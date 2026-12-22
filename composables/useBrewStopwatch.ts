// 新增紀錄的碼錶（2026-12-14，《02》§5「碼錶」）。計算全在 utils/stopwatch.ts，這裡只管：
//   準備           按「開始沖煮」只打開碼錶（mode = STOPWATCH_READY），按大按鈕才開始計時（2026-12-15）。
//                  準備狀態不寫暫存；在準備狀態收起就是關掉（mode 回到 null，頁首維持「開始沖煮」）
//   倒數           準備狀態按大按鈕先倒數 3 秒（2026-12-15）：每 100ms 看一次到了沒，到了就換成計時（開始的時間是按下之後剛好 3 秒，
//                  settleCountdown），那時才寫暫存。倒數中不寫：重新整理＝碼錶關掉。倒數中收起＝中止並關掉（和準備一樣）。
//                  只有畫面，不發聲、不震動（2026-12-15 Roger 決定）
//   狀態放哪裡     localStorage，key 跟著那一張表單的暫存（stopwatchDraftKey），再經過 useScopedDraftKey 加上使用者 id。
//                  每一次切換都立刻寫進去：重新整理、App 被關掉之後，照開始的時間戳記與切換紀錄恢復，碼錶接著走、不歸零。
//                  恢復時是收起的（頁首的計時膠囊），不自己展開
//   畫面多久更新   計時中每 250ms 更新一次 now。**只用來重畫**：數字一律從時間戳記現算，不累加計時器——
//                  背景分頁的計時器被暫停、iOS 鎖屏，回來時數字照樣是對的
//   螢幕不關       倒數與計時中要求 Screen Wake Lock（倒數一開始就要：那時還在按下大按鈕的手勢裡）；回到前景時重新要求（瀏覽器在切到背景時會自動放掉）。
//                  不支援（舊版 iOS Safari）或被拒就算了，不顯示任何訊息
//
// 和表單暫存的關係：表單暫存被放棄（「重新開始」「全部清除」）或儲存成功時，碼錶的狀態一起清掉（BrewForm 呼叫 clear）。
// 「填入紀錄」不清（2026-12-20）：BrewForm 呼叫 collapse，維持結束的狀態、頁首是計時膠囊，可以再打開來填一次。
// 只跟著使用者的動作清，不跟著 useFormDraft 的 onClear：那個在「暫存和初始狀態一樣」時也會觸發，會把正在跑的碼錶清掉。

export interface BrewStopwatch {
  /** 計時中或結束的狀態；沒開、準備、倒數都是 null */
  state: ComputedRef<StopwatchState | null>
  /** 準備：碼錶打開了、還沒開始計時 */
  ready: ComputedRef<boolean>
  /** 倒數中畫面上的數字（3、2、1）；不在倒數是 null */
  countdown: ComputedRef<number | null>
  /** 碼錶畫面打開（true）或收起成頁首的膠囊（false） */
  expanded: Ref<boolean>
  reading: ComputedRef<StopwatchReading | null>
  running: ComputedRef<boolean>
  /** 「開始沖煮」：打開碼錶，準備狀態（不計時） */
  start: () => void
  /** 大按鈕：準備時開始倒數、倒數中中止（回到準備），之後切換注水與停水 */
  press: () => void
  undo: () => void
  end: () => void
  resume: () => void
  /** 重新計時：回到準備，這次量的時間不保留（暫存清掉） */
  restart: () => void
  expand: () => void
  /** 收起：計時中、結束時回到表單（頁首的計時膠囊）；準備、倒數時是關掉碼錶 */
  collapse: () => void
  /** 關掉碼錶、清掉暫存的狀態（表單暫存被放棄、儲存成功）。填入紀錄之後不清，是 collapse（2026-12-20） */
  clear: () => void
}

interface WakeLockSentinelLike { released: boolean, release: () => Promise<void>, addEventListener: (type: 'release', cb: () => void) => void }

export function useBrewStopwatch(formDraftKey: string): BrewStopwatch {
  const storageKey = useScopedDraftKey(stopwatchDraftKey(formDraftKey))

  const mode = ref<StopwatchMode | null>(null)
  const state = computed(() => stopwatchToStore(mode.value))
  const ready = computed(() => mode.value === STOPWATCH_READY)
  const counting = computed(() => isCountdown(mode.value))
  const expanded = ref(false)
  const now = ref(Date.now())

  const reading = computed(() => (state.value ? readStopwatch(state.value, now.value) : null))
  const running = computed(() => state.value !== null && state.value.endedAt === null)
  const countdown = computed(() => (isCountdown(mode.value) ? countdownLeft(mode.value, now.value) : null))
  /** 要重畫、要螢幕不關：倒數與計時中 */
  const live = computed(() => counting.value || running.value)

  function persist() {
    if (!storageKey) return
    try {
      // 準備狀態不寫（stopwatchToStore 是 null）：重新整理之後沒有碼錶，頁首是「開始沖煮」
      if (state.value) localStorage.setItem(storageKey, packDraft(state.value))
      else localStorage.removeItem(storageKey)
    }
    catch {
      // 私密瀏覽或容量已滿：碼錶照樣能用，只是重新整理之後不會恢復
    }
  }

  function update(next: StopwatchMode | null) {
    mode.value = next
    now.value = Date.now()
    persist()
  }

  // ── 重畫 ──
  // 計時中 250ms；倒數中 100ms：數字換的時間、倒數結束換成 0:00 的時間最多晚 0.1 秒（開始的時間戳記本身不受影響）
  let timer: ReturnType<typeof setInterval> | null = null
  function tick() {
    now.value = Date.now()
    if (!mode.value) return
    const settled = settleCountdown(mode.value, now.value)
    if (settled !== mode.value) {
      mode.value = settled
      persist()
    }
  }
  function startTimer() {
    stopTimer()
    timer = setInterval(tick, counting.value ? 100 : 250)
  }
  function stopTimer() {
    if (timer) clearInterval(timer)
    timer = null
  }
  watch([counting, running], () => (live.value ? startTimer() : stopTimer()))

  // ── 螢幕不關 ──
  let lock: WakeLockSentinelLike | null = null
  async function holdScreen() {
    if (lock || !live.value || document.visibilityState !== 'visible') return
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock
    if (!wakeLock) return
    try {
      const sentinel = await wakeLock.request('screen')
      // 等待的期間結束了（或另一次要求已經拿到）：放掉這一個
      if (!live.value || lock) {
        void sentinel.release()
        return
      }
      lock = sentinel
      sentinel.addEventListener('release', () => { if (lock === sentinel) lock = null })
    }
    catch {
      // 不支援、低電量模式、沒有使用者手勢……都不顯示訊息
    }
  }
  function releaseScreen() {
    const held = lock
    lock = null
    if (held && !held.released) void held.release().catch(() => {})
  }
  watch(live, on => (on ? holdScreen() : releaseScreen()))

  function onVisible() {
    tick()
    if (document.visibilityState === 'visible') void holdScreen()
  }

  onMounted(() => {
    if (storageKey) {
      try {
        const saved = unpackDraft<unknown>(localStorage.getItem(storageKey))
        if (isStopwatchState(saved)) mode.value = saved
        else localStorage.removeItem(storageKey)
      }
      catch {}
    }
    now.value = Date.now()
    document.addEventListener('visibilitychange', onVisible)
    // watch 不會對 onMounted 之前就有的值觸發：恢復的碼錶要自己開始重畫、要求螢幕不關
    if (running.value) {
      startTimer()
      void holdScreen()
    }
  })

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisible)
    stopTimer()
    releaseScreen()
  })

  return {
    state,
    ready,
    countdown,
    expanded,
    reading,
    running,
    start: () => {
      update(STOPWATCH_READY)
      expanded.value = true
    },
    press: () => { if (mode.value) update(pressMain(mode.value, Date.now())) },
    undo: () => { if (state.value) update(undoSwitch(state.value)) },
    end: () => { if (state.value) update(endStopwatch(state.value, Date.now())) },
    resume: () => { if (state.value) update(resumeStopwatch(state.value)) },
    restart: () => { if (state.value) update(restartStopwatch()) },
    expand: () => { if (mode.value) expanded.value = true },
    collapse: () => {
      expanded.value = false
      // 準備、倒數時收起＝關掉：沒有東西要留（2026-12-15）。倒數已經到了（計時器還沒換畫面）的那一下照計時中收起
      if (mode.value) mode.value = settleCountdown(mode.value, Date.now())
      if (mode.value === STOPWATCH_READY || isCountdown(mode.value)) update(null)
      else persist()
    },
    clear: () => {
      expanded.value = false
      update(null)
    },
  }
}
