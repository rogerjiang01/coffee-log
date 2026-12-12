<script setup lang="ts">
// 沖煮紀錄詳情。
//
// 衍生值在此頁完整顯示，全部即時計算，不存資料庫（§8）。
//
// **記錄表單的唯讀版**（2026-11-25，《03》§4.22）：頁首之後是器材、沖煮、品飲三段（BrewReadonlySections，
// 和分享頁共用），最後是「和 M/D 那一杯相比」與動作按鈕。
//
// 檢視型畫面（《03》§3）：左上 ‹ 回上一頁（歷史式），分頁列保留（亮「紀錄」），編輯與刪除在內容區。

definePageMeta({ screen: 'view' })

const route = useRoute()
const supabase = useSupabaseClient()
const cache = useQueryCache()
const exitTo = useFlowExit()

const id = computed(() => String(route.params.id))

interface BrewDetail {
  id: string
  bean_id: string | null
  copied_from_brew_id: string | null
  brew_method_id: string | null
  grinder_id: string | null
  dripper_id: string | null
  kettle_id: string | null
  filter_id: string | null
  server_id: string | null
  dose: number | null
  water_temp: number | null
  grind_setting: number | null
  total_time: number | null
  brewed_at: string
  rating: number | null
  is_favorite: boolean
  tasting_notes: string | null
  intensity: Intensity | null
  beans: { id: string; name: string; roaster: string | null; roast_date: string | null; photo_path: string | null } | null
  brew_methods: { name: string } | null
  grinder: EquipmentNameRow | null
  dripper: EquipmentNameRow | null
  kettle: EquipmentNameRow | null
  filter: EquipmentNameRow | null
  server: EquipmentNameRow | null
}
interface EquipmentNameRow {
  custom_name: string | null
  equipment_catalog: { brand: string; model: string; variant: string | null } | null
}

const brew = ref<BrewDetail | null>(null)

// 豆袋照片：縮圖與原圖一次要（useBeanPhotos 的簽名網址快取，不經過分享的轉送）。
// 有 photo_path 時縮圖的位置一開始就留好，網址晚到也不跳動（PhotoZoom）
const { photoUrls } = useBeanPhotos()
const photo = ref<{ thumb: string, full: string } | null>(null)
const photoFailed = ref(false)
watch(() => brew.value?.beans?.photo_path ?? null, async (path) => {
  photo.value = null
  photoFailed.value = false
  if (!path) return
  const urls = await photoUrls(path).catch(() => null)
  // 要的途中換了一筆（或照片被移除）：這個結果已經不是現在這張
  if ((brew.value?.beans?.photo_path ?? null) !== path) return
  if (urls) photo.value = urls
  else photoFailed.value = true
}, { immediate: true })
const steps = ref<StepInput[]>([])
// 差異計算吃的是原始列（含 step_index），介面用的是轉換後的 StepInput，兩者分開留著
const rawSteps = ref<StepRow[]>([])
const tags = ref<string[]>([])
const loading = ref(true)
const loadError = ref('')
const notFound = ref(false)
const confirmOpen = ref(false)
const deleting = ref(false)
const actionError = ref('')

function stepSelect(brewId: string) {
  return supabase
    .from('brew_steps')
    .select('step_index, hold_seconds, cumulative_water, step_type, note')
    .eq('brew_id', brewId)
    .order('step_index')
}

async function fetchBrew() {
  const { data, error } = await supabase
    .from('brews')
    .select(`
      id, bean_id, copied_from_brew_id, brew_method_id, grinder_id, dripper_id, kettle_id, filter_id, server_id,
      dose, water_temp, grind_setting, total_time, brewed_at,
      rating, is_favorite, tasting_notes, intensity,
      beans ( id, name, roaster, roast_date, photo_path ),
      brew_methods ( name ),
      grinder:grinder_id ( custom_name, equipment_catalog ( brand, model, variant ) ),
      dripper:dripper_id ( custom_name, equipment_catalog ( brand, model, variant ) ),
      kettle:kettle_id ( custom_name, equipment_catalog ( brand, model, variant ) ),
      filter:filter_id ( custom_name, equipment_catalog ( brand, model, variant ) ),
      server:server_id ( custom_name, equipment_catalog ( brand, model, variant ) )
    `)
    .eq('id', id.value)
    .maybeSingle()
  if (error) throw toError(error)
  return data as unknown as BrewDetail | null
}

async function fetchSteps(brewId: string) {
  const { data, error } = await stepSelect(brewId)
  if (error) throw toError(error)
  return (data ?? []) as unknown as StepRow[]
}

async function fetchTags() {
  const { data, error } = await supabase
    .from('brew_flavor_tags').select('flavor_tags ( name )').eq('brew_id', id.value)
  if (error) throw toError(error)
  return ((data ?? []) as unknown as { flavor_tags: { name: string } | null }[])
    .map(row => row.flavor_tags?.name)
    .filter((name): name is string => !!name)
}

async function load() {
  loadError.value = ''
  const fail = (e: unknown) => { loadError.value = `讀不到資料：${errorText(e)}` }

  // 三個查詢都只靠網址上的 id，彼此不相依，一起發
  const brewQuery = cache.swr(cacheKeys.brew(id.value), fetchBrew, {
    apply: (data) => {
      if (!data) {
        notFound.value = true
        return
      }
      brew.value = data
    },
    onError: fail,
  })
  const stepQuery = cache.swr(cacheKeys.brewSteps(id.value), () => fetchSteps(id.value), {
    apply: (rows) => {
      rawSteps.value = rows
      steps.value = toStepInputs(rows)
    },
    onError: fail,
  })
  const tagQuery = cache.swr(cacheKeys.brewTags(id.value), fetchTags, {
    apply: (names) => { tags.value = names },
  })

  loading.value = !(brewQuery.hit && stepQuery.hit && tagQuery.hit)
  await Promise.all([brewQuery.settled, stepQuery.settled, tagQuery.settled])
  loading.value = false

  // 差異不擋主要內容：頁面先顯示出來，差異區塊等來源紀錄回來再出現。
  // 差異拿不到就不顯示那一區，不要用它蓋掉已經看得到的內容。
  loadDiff().catch(() => {})
}

onMounted(load)

// ── 和 M/D 那一杯相比（《02》§7）────────────────────────
// 比較對象：複製來的比複製來源，不是的比同一支豆子在它之前的最近一筆（utils/compareTarget.ts）。
// 即時計算，不存資料庫——存下來會在比較對象被編輯時失準。
const compare = useBrewComparison()
const comparison = ref<Comparison | null>(null)

async function loadDiff() {
  const current = brew.value
  if (!current) return
  comparison.value = await compare(current as unknown as Parameters<typeof compare>[0], rawSteps.value)
}

// 顯示用：舊紀錄的攪拌段併進相鄰的段（utils/brewSteps.ts）。差異計算自己也會先併掉攪拌段（utils/brewDiff.ts），和這裡顯示的是同一組段；複製用的仍是原本的 steps（表單載入時再併）
const displaySteps = computed(() => withoutStir(steps.value))
// 養豆天數的寫法（烘焙當天／養豆第 N 天，算不出來是 null）
// 咖啡店名：標題上一行（《03》§4.5.3 寫法 A）。沒填或只有空白不顯示
const roaster = computed(() => brew.value?.beans?.roaster?.trim() || null)
const restLabel = computed(() => restDayLabel(
  restDays(brew.value?.beans?.roast_date, brew.value ? new Date(brew.value.brewed_at) : undefined),
))

// 器材的顯示名稱：型錄是「品牌 · 型號 版本」，自建是自建名稱
const equipmentName = (row: EquipmentNameRow | null) => row ? equipmentOptionName(row) : null


async function destroy() {
  deleting.value = true
  const { error } = await supabase.from('brews').delete().eq('id', id.value)
  deleting.value = false
  confirmOpen.value = false
  if (error) {
    actionError.value = `刪除失敗：${errorText(error)}`
    return
  }
  cache.invalidateAfter({ kind: 'brew' })
  // 回到這筆紀錄原本所在的列表（紀錄分頁）。
  // 不留在 history 裡：刪除後按返回不會看到「找不到」（useFlowExit）
  await exitTo(BREW_BACK_FALLBACK)
}
</script>

<template>
  <!-- --detail-side-col：右側一欄的寬（豆袋照片 64、size-16 ＋ 和左欄的間距 16、gap-4）。標題列的豆名停在它的左緣 -->
  <main class="mx-auto px-5 pt-10" :style="{ maxWidth: 'var(--content-max)', '--detail-side-col': 'calc(4rem + 1rem)' }">
    <!-- ‹ 在所有狀態判斷之外：讀取中、讀取失敗、找不到都要看得到。
         歷史式：回到使用者實際來的地方（紀錄分頁、豆子的比較表、分享頁的「前往紀錄」），
         沒有上一頁（外部連結直接打開）才回紀錄分頁（《03》§3、BREW_BACK_FALLBACK） -->
    <PageHeader :back="BREW_BACK_FALLBACK" />

    <p v-if="loadError" role="alert" class="mt-4 text-sm" :style="{ color: 'var(--danger)' }">{{ loadError }}</p>
    <!-- 整頁都讀不到時才給重試；已經有內容（例如只有分段讀不到）時，紅字就夠了 -->
    <AppButton variant="outline" block
      v-if="loadError && !brew && !notFound && !loading"
      class="mt-4"
      @click="load"
    >
      重試
    </AppButton>

    <!-- 骨架：版面結構立刻畫出來，資料回來再填。
         這不會讓資料變快，但空白加「讀取中」與有形狀的頁面，感受差很多。 -->
    <div v-if="loading" aria-busy="true" aria-label="讀取中">
      <SkeletonBlock width="60%" height="1.75rem" class="mt-4" />
      <SkeletonBlock width="9rem" height="0.875rem" class="mt-2" />
      <div class="mt-8 space-y-3">
        <SkeletonBlock v-for="n in 6" :key="n" height="1.25rem" />
      </div>
    </div>

    <template v-else-if="notFound">
      <h1 class="mt-4 text-display-s font-medium">找不到這筆紀錄</h1>
    </template>

    <template v-else-if="brew">
      <!-- 最右端是分享（《03》§4.13.1）：它自己垂直置中，不跟著豆名對齊基線。
           範例紀錄的標示寫在豆名裡（「範例-…」，《01》§13.2），不另外放標籤。
           **豆名的右緣固定停在照片那一欄的左緣**（2026-11-29）：從內容右緣往左 --detail-side-col（照片 64 ＋ 和左欄的間距 16 ＝ 80），
           不論有沒有照片。分享鈕（44）靠右、在這一欄裡；原本豆名一路排到分享鈕旁邊，只隔 8px -->
      <!-- 咖啡店名在豆名上一行（《03》§4.5.3 寫法 A，和豆子詳情、結算頁的主圖標題一樣）：Heading S、--text-muted。
           不是連結，豆名的連結維持原樣。右緣和豆名停在同一條線。沒有店名時不留空行。
           放在 h1 外面、DOM 順序在前：螢幕閱讀器先唸店名再唸豆名，和豆子詳情相同 -->
      <p
        v-if="roaster" class="mt-4 text-heading-s font-medium break-words text-muted"
        :style="{ maxWidth: 'calc(100% - var(--detail-side-col))' }"
      >{{ roaster }}</p>
      <div class="flex items-baseline gap-2" :class="roaster ? 'mt-1.5' : 'mt-4'">
        <h1 class="min-w-0 text-display-m font-medium" :style="{ maxWidth: 'calc(100% - var(--detail-side-col))' }">
          <!-- 豆名通往豆子詳情（《02》§7.2）。連結樣式照《03》：--accent、底線。
               行內元素的上下內距不影響行高，只把可點範圍加到 44px -->
          <NuxtLink
            v-if="brew.beans"
            :to="`/beans/${brew.beans.id}`"
            class="py-1.5 underline underline-offset-4"
            :style="{ color: 'var(--accent)' }"
          >{{ brew.beans.name }}</NuxtLink>
          <template v-else>沒有指定豆子</template>
        </h1>
        <BrewShare
          :brew-id="brew.id"
          :bean-name="brew.beans?.name ?? '沒有指定豆子'"
          :roaster="roaster"
          :brewed-at="brew.brewed_at"
          :has-notes="!!brew.tasting_notes?.trim()"
          :photo-path="brew.beans?.photo_path ?? null"
        />
      </div>
      <!-- 日期與星等在左、豆袋照片在右，垂直置中，與分享頁同一個版面（《03》§4.14）。
           標題列不動、維持全寬；沒有照片時只剩左邊一欄 -->
      <!-- 間距 gap-4（16）與照片的 64 加起來就是 --detail-side-col（80），標題列的豆名停在同一條線 -->
      <div class="mt-1 flex items-center gap-4">
        <div class="min-w-0 flex-1">
          <!-- 日期時間一行、養豆天數一行（2026-11-25，《03》§4.22）：不擠成一行中間點分隔（§1）。
               算不出養豆天數時只有日期。參數裡不再另列養豆天數 -->
          <!-- 日期與時刻各自不斷行，兩者之間可以換行（320px） -->
          <p class="text-sm tabular-nums text-muted"><span class="whitespace-nowrap">{{ brewedDate(brew.brewed_at) }}</span> <span class="whitespace-nowrap">{{ brewedTime(brew.brewed_at) }}</span></p>
          <p v-if="restLabel" class="text-sm tabular-nums text-muted">{{ restLabel }}</p>
          <!-- 評分與收藏是兩個獨立欄位，分開顯示 -->
          <div v-if="brew.rating !== null || brew.is_favorite" class="mt-3 flex items-center gap-3">
            <StarDisplay v-if="brew.rating !== null" :rating="brew.rating" />
            <span v-if="brew.is_favorite" class="flex items-center gap-1 text-sm" :style="{ color: 'var(--favorite)' }">
              <svg
                width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"
                fill="var(--favorite)" stroke="var(--favorite)"
                stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
              >
                <path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" />
              </svg>
              收藏
            </span>
          </div>
        </div>
        <PhotoZoom
          v-if="brew.beans?.photo_path && !photoFailed"
          :thumb="photo?.thumb ?? null"
          :full="photo?.full ?? null"
          :alt="brew.beans.name"
        />
      </div>

      <!-- 器材、沖煮、品飲、比較：每一段是 FormSection ＋ 一張卡片，段落之間和記錄表單一樣是 --gap-section -->
      <div class="mt-8 flex flex-col" :style="{ gap: 'var(--gap-section)' }">
        <BrewReadonlySections
          :grinder="equipmentName(brew.grinder)"
          :grind-setting="brew.grind_setting"
          :dripper="equipmentName(brew.dripper)"
          :kettle="equipmentName(brew.kettle)"
          :filter="equipmentName(brew.filter)"
          :server="equipmentName(brew.server)"
          :dose="brew.dose"
          :water-temp="brew.water_temp"
          :total-time="brew.total_time"
          :method-name="brew.brew_methods?.name ?? null"
          :steps="displaySteps"
          :intensity="brew.intensity"
          :flavor-tags="tags"
          :notes="brew.tasting_notes"
        />

        <!-- 和 M/D 那一杯相比（BrewCompareSection，結算頁共用）。
             沒有比較對象、或沒有任何一列（參數相同、沒有兩邊的評分）時整個區塊不顯示 -->
        <BrewCompareSection v-if="comparison" :comparison="comparison" />
      </div>

      <p v-if="actionError" role="alert" class="mt-6 text-sm" :style="{ color: 'var(--danger)' }">
        {{ actionError }}
      </p>

      <!-- 本產品最高頻的操作是複製而非從空白新增，
           所以這是此頁權重最高的按鈕，編輯與刪除退居次要。 -->
      <AppButton block
        :to="`/brews/new?copy=${brew.id}`"
        class="mt-8"
      >
        照這次再沖一次
      </AppButton>

      <!-- 編輯與刪除在內容區，不在頂部角落（《03》§3）：頂部角落只留給 ‹ -->
      <AppButton variant="outline" block
        :to="`/brews/${brew.id}/edit`"
        class="mt-3"
      >
        編輯
      </AppButton>

      <AppButton variant="text" tone="danger" block
        class="mt-3"
        @click="confirmOpen = true"
      >
        刪除
      </AppButton>

      <ConfirmDialog
        :open="confirmOpen"
        title="刪除這筆紀錄"
        body="刪除後無法復原。分段會一併刪除，豆子會保留。"
        confirm-label="刪除"
        :busy="deleting"
        @cancel="confirmOpen = false"
        @confirm="destroy"
      />
    </template>
  </main>
</template>
