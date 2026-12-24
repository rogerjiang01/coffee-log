<script setup lang="ts">
// 新增沖煮紀錄。
//
// 三種進入方式共用同一個表單，差別只在初始值（《02-功能規格》§5）：
//   /brews/new              從空白新增，帶入常用器材
//   /brews/new?bean={id}    同上，豆子已選定
//   /brews/new?copy={id}    複製既有紀錄
//
// 複製是本產品最高頻的路徑，優先做對。
//
// 流程型畫面（《03》§3）：左上 ‹ 離開（暫存保留），沒有分頁列，底部是儲存。

definePageMeta({ screen: 'flow' })

const route = useRoute()
const supabase = useSupabaseClient()
const cache = useQueryCache()
const saveEvent = useBrewSaveEvent()
const summaryTicket = useSummaryTicket()
const userId = useCurrentUserId()

const form = ref<{ clearDraft: () => void } | null>(null)
const saving = ref(false)
const error = ref('')

const ready = ref(false)
const initial = ref<Partial<BrewFormValues> | undefined>(undefined)
const initialSteps = ref<StepInput[] | undefined>(undefined)
const copiedFrom = ref<string | null>(null)
/** 帳號的第一筆紀錄：標題下方多一句說明。表單出現之前就要知道，不然表單會被往下推（utils/firstBrew.ts） */
const firstBrew = ref(false)
const { countOwnBrews } = useBrewStats()

// 暫存依進入方式分開：複製 A 的暫存不能還原進複製 B（《02》§6、utils/draft.ts）
const entry = {
  copy: typeof route.query.copy === 'string' ? route.query.copy : null,
  bean: typeof route.query.bean === 'string' ? route.query.bean : null,
}
const draftKey = newBrewDraftKey(entry)
// 打開、第一次改動、存成功各記一筆（《01》§9.3）
const formEvents = useBrewFormEvents(brewSaveEntry(draftKey))
// ‹ 離開：有上一頁就退回上一頁；沒有上一頁時才看網址（utils/navigation.ts）——
// 複製回來源紀錄、指定豆子回那支豆子、都沒有回總覽
const leaveTo = newBrewLeaveTarget(entry)

// 碼錶（2026-12-14，《02》§5「碼錶」）：只有新增（含再沖一次）有，編輯頁沒有。狀態跟著這一張表單的暫存走
const stopwatch = useBrewStopwatch(draftKey)
const timerPhase = computed(() => {
  const reading = stopwatch.reading.value
  if (!reading) return ''
  // 結束之後收起（重新整理、返回手勢）：最後一段在停水中結束是滴漏，在注水中結束是注水
  if (stopwatch.state.value?.endedAt != null) {
    const last = reading.laps.at(-1)!
    return last.hold === null ? `注水 ${secondsToClock(last.pour)}` : `滴漏 ${secondsToClock(last.hold)}`
  }
  return `${reading.phase === 'pour' ? '注水' : '停水'} ${secondsToClock(reading.phaseSeconds)}`
})

onMounted(async () => {
  try {
    sweepExpiredDrafts(localStorage)
  }
  catch {
    // 私密瀏覽等情況讀不到 localStorage：沒得掃就算了，不影響開表單
  }

  const beanId = typeof route.query.bean === 'string' ? route.query.bean : null
  const copyId = typeof route.query.copy === 'string' ? route.query.copy : null

  if (!copyId) {
    // 只帶豆子。常用器材由表單帶入（下面的 default-equipment），不靠「沒有初始值」
    if (beanId) initial.value = { bean_id: beanId }
    firstBrew.value = await isFirstBrew(cache.peek<StatBrew[]>(cacheKeys.brewStats())?.data ?? null, countOwnBrews)
    ready.value = true
    return
  }

  try {
    // 分段查的是 brew_id = copyId，而 copyId 從網址就拿到了，
    // 不必等上一筆查詢回來才發，兩個一起送。
    const [brewResult, stepResult] = await Promise.all([
      supabase
        .from('brews')
        .select('bean_id, brew_method_id, dose, water_temp, water_type, grinder_id, grind_setting, dripper_id, kettle_id, filter_id, server_id, total_time')
        .eq('id', copyId)
        .maybeSingle(),
      supabase
        .from('brew_steps')
        .select('step_index, hold_seconds, cumulative_water, step_type, note')
        .eq('brew_id', copyId)
        .order('step_index'),
    ])
    const data = brewResult.data

    if (data) {
      const source = data as unknown as Record<string, unknown>
      // 帶入參數與器材；品飲欄位一律不繼承——那是這一次的新體驗。
      // brewed_at 不帶入，用表單預設的當下。
      initial.value = {
        bean_id: (source.bean_id as string | null) ?? null,
        brew_method_id: (source.brew_method_id as string | null) ?? null,
        dose: (source.dose as number | null) ?? null,
        water_temp: (source.water_temp as number | null) ?? null,
        water_type: (source.water_type as string | null) ?? '',
        grinder_id: (source.grinder_id as string | null) ?? null,
        grind_setting: (source.grind_setting as number | null) ?? null,
        dripper_id: (source.dripper_id as string | null) ?? null,
        kettle_id: (source.kettle_id as string | null) ?? null,
        filter_id: (source.filter_id as string | null) ?? null,
        server_id: (source.server_id as string | null) ?? null,
        total_time: (source.total_time as number | null) ?? null,
        brewed_at: toLocalInput(new Date()),
      }
      copiedFrom.value = copyId

      const rows = (stepResult.data ?? []) as unknown as StepRow[]
      // 完整分段，含備註與攪拌標記。注水秒數不帶（上面沒有選 pour_seconds，toStepInputs 給 null）：
      // 那是上一杯碼錶量的，這一杯還沒沖；stopwatch_used 也從 false 開始（2026-12-14）
      if (rows.length) {
        initialSteps.value = toStepInputs(rows)
      }
    }
    else {
      error.value = '找不到要複製的那筆紀錄'
    }
  }
  catch (e) {
    error.value = `讀不到來源紀錄：${errorText(e)}`
  }
  finally {
    ready.value = true
  }
})

/**
 * 上一次儲存建好了紀錄、但分段沒寫進去時的那筆 id。
 * 有值時再按儲存會補寫這一筆，不再新增（utils/brewSave.ts）
 */
const pendingBrewId = ref<string | null>(null)

async function onSubmit(payload: {
  values: BrewFormValues
  steps: StepInput[]
  flavorTagIds: string[]
  formDurationSeconds: number
  paramsDurationSeconds: number
  tastingDurationSeconds: number
  resumed: boolean | null
}) {
  if (!userId.value) {
    error.value = SESSION_EXPIRED
    return
  }
  const { values, steps, flavorTagIds, formDurationSeconds, paramsDurationSeconds, tastingDurationSeconds, resumed } = payload

  saving.value = true
  error.value = ''

  const row = {
    user_id: userId.value,
    bean_id: values.bean_id,
    brew_method_id: values.brew_method_id,
    dose: values.dose,
    water_temp: values.water_temp,
    water_type: waterTypeForSave(values.water_type),
    grinder_id: values.grinder_id,
    grind_setting: values.grind_setting,
    dripper_id: values.dripper_id,
    kettle_id: values.kettle_id,
    filter_id: values.filter_id,
    server_id: values.server_id,
    total_time: values.total_time,
    // 碼錶的「填入紀錄」按過才是 true（《01》§3.5）
    stopwatch_used: values.stopwatch_used,
    rating: values.rating,
    is_favorite: values.is_favorite,
    tasting_notes: values.tasting_notes.trim() || null,
    intensity: Object.keys(values.intensity).length ? values.intensity : null,
    brewed_at: fromLocalInput(values.brewed_at) ?? new Date().toISOString(),
    // 自動 diff 的唯一資料來源（§3.5）
    copied_from_brew_id: copiedFrom.value,
    // 產品指標，使用者不可見（§9）。兩段相加小於或等於總耗時，差額是日期這類欄位
    form_duration_seconds: formDurationSeconds,
    params_duration_seconds: paramsDurationSeconds,
    tasting_duration_seconds: tastingDurationSeconds,
  }

  // 分段：填什麼存什麼，沒有換算；最後一段的停留由 toStepRows 設成 null
  const result = await saveNewBrew({
    insertBrew: async (brewRow) => {
      const { data, error } = await supabase.from('brews').insert(brewRow as never).select('id').single()
      return { id: (data as { id: string } | null)?.id ?? null, error }
    },
    updateBrew: async (brewId, brewRow) => {
      const { error } = await supabase.from('brews').update(brewRow as never).eq('id', brewId)
      return { error }
    },
    writeSteps: async (brewId, replace) => {
      if (replace) {
        const { error } = await supabase.from('brew_steps').delete().eq('brew_id', brewId)
        if (error) return { error }
      }
      const stepRows = toStepRows(steps).map(step => ({ ...step, brew_id: brewId, user_id: userId.value }))
      if (!stepRows.length) return { error: null }
      const { error } = await supabase.from('brew_steps').insert(stepRows as never)
      return { error }
    },
  }, pendingBrewId.value, row)

  if (!result.ok && result.stage === 'brew') {
    saving.value = false
    error.value = `儲存失敗：${errorText(result.error)}`
    return
  }
  if (!result.ok) {
    // 紀錄已經建好了：記住它，再按一次儲存就補寫這一筆，不會多出一筆重複的紀錄
    pendingBrewId.value = result.id
    saving.value = false
    error.value = `紀錄已儲存，分段儲存失敗。請再按一次儲存。（${errorCause(result.error)}）`
    return
  }
  const brewId = result.id
  pendingBrewId.value = null

  if (flavorTagIds.length) {
    await supabase.from('brew_flavor_tags').insert(
      flavorTagIds.map(id => ({ brew_id: brewId, flavor_tag_id: id, user_id: userId.value })) as never,
    )
  }

  // 耗時：每次儲存記一列（§9.2）。寫在 clearDraft 之前——清暫存會把計時器歸零。
  // 失敗不影響已經存好的紀錄，也不顯示錯誤。表單事件的 save 一起送，換頁前送完
  await Promise.all([
    saveEvent.record({
      brewId,
      userId: userId.value,
      entry: brewSaveEntry(draftKey),
      duration: { total: formDurationSeconds, params: paramsDurationSeconds, tasting: tastingDurationSeconds },
    }),
    formEvents.record('save', resumed),
  ])

  // 存成功了，這份暫存沒有用了（碼錶的狀態一起清，BrewForm 的 clearDraft）
  form.value?.clearDraft()
  cache.invalidateAfter({ kind: 'brew' })
  // 結算頁（《02》§5「結算頁」）：取代表單那一筆，返回時不會回到表單。
  // ticket 讓結算頁知道這一筆是剛建立的；分段失敗後重按儲存、補寫成功也走到這裡
  summaryTicket.value = brewId
  await navigateTo(summaryPath(brewId), { replace: true })
}
</script>

<template>
  <main class="mx-auto pt-10 pb-16" :style="{ maxWidth: 'var(--content-max)', paddingInline: 'var(--form-gutter)' }">
    <!-- ‹ 是「離開」不是「取消」：暫存留著，回來還在（《04》）。
         會丟掉內容的動作才叫取消，這一頁沒有 -->
    <PageHeader :title="copiedFrom ? '再沖一次' : '新增紀錄'" :back="leaveTo" back-label="離開">
      <!-- 頁首右側是這一頁的主要動作（《03》§3）：碼錶的膠囊。還沒開始是「開始沖煮」；開始之後是計時膠囊，點了展開碼錶。
           一進新增紀錄（含再沖一次）就在，固定浮在頁首原本的位置、捲動表單時一直看得到——和 ‹ 一樣由 PageHeader 固定（2026-12-16，
           原本是這一頁自己的 .stopwatch-pill--fixed）；標題跟著頁面捲（《03》§3「頁首」）。
           表單還在讀取時不放：按下去要能填回表單 -->
      <template #end>
        <template v-if="ready">
          <HeaderPill v-if="!stopwatch.state.value" icon="play" @click="stopwatch.start()">開始沖煮</HeaderPill>
          <HeaderPill
            v-else
            variant="timer"
            :time="secondsToClock(stopwatch.reading.value?.total ?? 0)"
            :phase="timerPhase"
            @click="stopwatch.expand()"
          />
        </template>
      </template>
    </PageHeader>

    <!-- 骨架：表單的分組卡片先佔位，等資料回來換成真的表單。
         §6 不做進場動畫，所以是靜態色塊。 -->
    <div v-if="!ready" aria-busy="true" aria-label="讀取中" class="mt-8 space-y-4">
      <div
        v-for="card in 3" :key="card"
        class="form-card-corners border p-5"
        :style="{ borderColor: 'var(--border)', background: 'var(--surface)' }"
      >
        <SkeletonBlock width="5rem" height="0.875rem" />
        <div class="mt-4 space-y-4">
          <SkeletonBlock v-for="row in 3" :key="row" height="1.5rem" />
        </div>
      </div>
    </div>

    <!-- 第一次新增紀錄的提示：左側和卡片裡的字對齊，樣式是卡片下方的說明（FormNote） -->
    <FormNote v-if="ready && firstBrew" class="card-pad-x mt-3">{{ FIRST_BREW_HINT }}</FormNote>

    <div v-if="ready" class="mt-8">
      <BrewForm
        ref="form"
        :draft-key="draftKey"
        :stopwatch="stopwatch"
        :initial="initial"
        :initial-steps="initialSteps"
        :default-equipment="!copiedFrom"
        submit-label="儲存"
        :busy="saving"
        :error="error"
        @opened="formEvents.record('open', $event)"
        @edited="formEvents.record('input', $event)"
        @submit="onSubmit"
      />
    </div>
  </main>
</template>
