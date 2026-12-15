// 新增紀錄的碼錶（2026-12-14，《02》§5「碼錶」）。計算全在 utils/stopwatch.ts，這裡只管：
//   狀態放哪裡     localStorage，key 跟著那一張表單的暫存（stopwatchDraftKey），再經過 useScopedDraftKey 加上使用者 id。
//                  每一次切換都立刻寫進去：重新整理、App 被關掉之後，照開始的時間戳記與切換紀錄恢復，碼錶接著走、不歸零。
//                  恢復時是收起的（頁首的計時膠囊），不自己展開
//   畫面多久更新   計時中每 250ms 更新一次 now。**只用來重畫**：數字一律從時間戳記現算，不累加計時器——
//                  背景分頁的計時器被暫停、iOS 鎖屏，回來時數字照樣是對的
//   螢幕不關       計時中要求 Screen Wake Lock；回到前景時重新要求（瀏覽器在切到背景時會自動放掉）。
//                  不支援（舊版 iOS Safari）或被拒就算了，不顯示任何訊息
//
// 和表單暫存的關係：表單暫存被放棄（「重新開始」「全部清除」）或儲存成功時，碼錶的狀態一起清掉（BrewForm 呼叫 clear）。
// 只跟著使用者的動作清，不跟著 useFormDraft 的 onClear：那個在「暫存和初始狀態一樣」時也會觸發，會把正在跑的碼錶清掉。

export interface BrewStopwatch {
  state: Ref<StopwatchState | null>
  /** 碼錶畫面打開（true）或收起成頁首的膠囊（false） */
  expanded: Ref<boolean>
  reading: ComputedRef<StopwatchReading | null>
  running: ComputedRef<boolean>
  start: () => void
  toggle: () => void
  undo: () => void
  end: () => void
  resume: () => void
  expand: () => void
  collapse: () => void
  /** 關掉碼錶、清掉暫存的狀態（填入紀錄之後、表單暫存被放棄、儲存成功） */
  clear: () => void
}

interface WakeLockSentinelLike { released: boolean, release: () => Promise<void>, addEventListener: (type: 'release', cb: () => void) => void }

export function useBrewStopwatch(formDraftKey: string): BrewStopwatch {
  const storageKey = useScopedDraftKey(stopwatchDraftKey(formDraftKey))

  const state = ref<StopwatchState | null>(null)
  const expanded = ref(false)
  const now = ref(Date.now())

  const reading = computed(() => (state.value ? readStopwatch(state.value, now.value) : null))
  const running = computed(() => state.value !== null && state.value.endedAt === null)

  function persist() {
    if (!storageKey) return
    try {
      if (state.value) localStorage.setItem(storageKey, packDraft(state.value))
      else localStorage.removeItem(storageKey)
    }
    catch {
      // 私密瀏覽或容量已滿：碼錶照樣能用，只是重新整理之後不會恢復
    }
  }

  function update(next: StopwatchState | null) {
    state.value = next
    now.value = Date.now()
    persist()
  }

  // ── 重畫 ──
  let timer: ReturnType<typeof setInterval> | null = null
  watch(running, (on) => {
    if (on && !timer) timer = setInterval(() => { now.value = Date.now() }, 250)
    if (!on && timer) {
      clearInterval(timer)
      timer = null
    }
  })

  // ── 螢幕不關 ──
  let lock: WakeLockSentinelLike | null = null
  async function holdScreen() {
    if (lock || !running.value || document.visibilityState !== 'visible') return
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock
    if (!wakeLock) return
    try {
      const sentinel = await wakeLock.request('screen')
      // 等待的期間結束了（或另一次要求已經拿到）：放掉這一個
      if (!running.value || lock) {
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
  watch(running, on => (on ? holdScreen() : releaseScreen()))

  function onVisible() {
    now.value = Date.now()
    if (document.visibilityState === 'visible') void holdScreen()
  }

  onMounted(() => {
    if (storageKey) {
      try {
        const saved = unpackDraft<unknown>(localStorage.getItem(storageKey))
        if (isStopwatchState(saved)) state.value = saved
        else localStorage.removeItem(storageKey)
      }
      catch {}
    }
    now.value = Date.now()
    document.addEventListener('visibilitychange', onVisible)
    // watch 不會對 onMounted 之前就有的值觸發：恢復的碼錶要自己開始重畫、要求螢幕不關
    if (running.value) {
      timer = setInterval(() => { now.value = Date.now() }, 250)
      void holdScreen()
    }
  })

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisible)
    if (timer) clearInterval(timer)
    timer = null
    releaseScreen()
  })

  return {
    state,
    expanded,
    reading,
    running,
    start: () => {
      update(startStopwatch(Date.now()))
      expanded.value = true
    },
    toggle: () => { if (state.value) update(switchPhase(state.value, Date.now())) },
    undo: () => { if (state.value) update(undoSwitch(state.value)) },
    end: () => { if (state.value) update(endStopwatch(state.value, Date.now())) },
    resume: () => { if (state.value) update(resumeStopwatch(state.value)) },
    expand: () => { if (state.value) expanded.value = true },
    collapse: () => { expanded.value = false },
    clear: () => {
      expanded.value = false
      update(null)
    },
  }
}
