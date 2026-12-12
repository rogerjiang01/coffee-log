<script setup lang="ts">
// 豆袋照片（《02-功能規格》§9）。
//
// 放在新增表單的最上方，是「不想打字的人」的逃生路徑：
// 壓縮在這裡完成，上傳時機由父層決定（新增時要先有 bean id）。
//
// 流程：選照片 → 裁切（正方形）→ 壓縮 → 交給父層。**裁切先於壓縮**，
// 壓縮仍走既有流程（長邊 1600、品質 0.8、WebP、2MB 上限）。
// 只存裁切後的圖，不存原圖與裁切參數——照片的用途是辨識，
// 使用者裁的時候本來就會把重要資訊框進去。
//
// 豆子表單與沖煮表單裡的就地新增都用這個元件，裁切因此兩處都有。

const props = defineProps<{
  previewUrl: string | null
  /** 照片欄位的說明，例如暫存裡的照片沒能還原 */
  notice?: string
}>()

const emit = defineEmits<{
  picked: [CompressedImage | null]
}>()

const localPreview = ref<string | null>(null)
/** 剛選的原圖，等裁切。有值時顯示裁切介面 */
const pending = ref<File | null>(null)
const working = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

const shown = computed(() => localPreview.value ?? props.previewUrl)

function openPicker() {
  fileInput.value?.click()
}

function onPick(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  error.value = ''
  if (!file.type.startsWith('image/')) {
    error.value = '這個檔案不是圖片'
    resetInput()
    return
  }
  pending.value = file
}

/** 同一張圖取消後再選一次時，change 事件才會再觸發 */
function resetInput() {
  if (fileInput.value) fileInput.value.value = ''
}

async function onCropped(cropped: Blob) {
  pending.value = null
  resetInput()
  working.value = true
  try {
    const compressed = await compressBeanPhoto(cropped)
    if (localPreview.value) URL.revokeObjectURL(localPreview.value)
    localPreview.value = URL.createObjectURL(compressed.blob)
    emit('picked', compressed)
  }
  catch (e) {
    console.warn('[photo-field] 照片壓縮沒有成功', e)
    error.value = errorText(e)
  }
  working.value = false
}

/**
 * 裁切介面按取消：回到選照片之前的狀態，不保留這張。
 *
 * **不 emit picked(null)。** 編輯既有豆子時按「更換照片」再取消，
 * 原本那張照片要留著——emit null 會讓父層以為使用者要移除照片。
 * 「不保留」指的是剛選的這張，不是原本就有的那張。
 */
function onCropCancel() {
  pending.value = null
  resetInput()
}

/**
 * 從外面交一張照片進來裁切（拍豆袋辨識：照片框裡的辨識按鈕有自己的檔案輸入，選好之後裁切封面和辨識同時開始，
 * 《02》§9.1）。和自己選的一樣走裁切 → 壓縮 → picked
 */
function crop(file: File) {
  error.value = ''
  if (!file.type.startsWith('image/')) {
    error.value = '這個檔案不是圖片'
    return
  }
  pending.value = file
}

defineExpose({ crop })

function clear() {
  if (localPreview.value) URL.revokeObjectURL(localPreview.value)
  localPreview.value = null
  if (fileInput.value) fileInput.value.value = ''
  emit('picked', null)
}

onBeforeUnmount(() => {
  if (localPreview.value) URL.revokeObjectURL(localPreview.value)
})
</script>

<template>
  <div role="group" aria-label="豆袋照片">
    <!-- 不寫欄位標籤（2026-11-24 拿掉「豆袋照片」）：框裡的「拍照或上傳照片」本身就說了是照片。
         畫面上沒有的這四個字留給螢幕閱讀器：整個欄位是「豆袋照片」這一組（外層的 aria-label） -->
    <!-- 單一檔案輸入，兩個按鈕都觸發它。tabindex -1：sr-only 只是看不見，
         鍵盤照樣會停在它上面，而它沒有名稱；要選照片走框裡的按鈕或「更換照片」 -->
    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      class="sr-only"
      tabindex="-1"
      @change="onPick"
    >

    <!-- 圓角和下方表單的卡片一致（--radius-card-lg 24px 與它的轉角形狀，2026-11-24）。
         裡面的照片沒有自己的圓角，由這個框裁切，所以沒有內外圓角的問題（《03》§2.3.1） -->
    <div
      class="form-card-corners overflow-hidden border"
      :style="{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--shadow-light)' }"
    >
      <!-- 正方形，與裁切框、列表縮圖同一個比例：使用者在裁切畫面框的，
           就是這裡與之後每一處看到的。object-cover 只為了裁切上線前存的
           非正方形舊照片——正方形的圖放進正方形的容器，它不會再裁掉任何東西。 -->
      <img
        v-if="shown"
        :src="shown"
        alt="豆袋照片"
        class="block aspect-square w-full object-cover"
      >
      <!-- 沒有照片時框裡放什麼可以換掉（豆子表單放拍豆袋辨識的按鈕，《03》§4.26）。照 Figma D 高 200px -->
      <div
        v-else-if="$slots.empty && !working"
        class="flex w-full items-center justify-center px-4 py-10 text-center"
        :style="{ minHeight: '200px' }"
      >
        <slot name="empty" />
      </div>
      <button
        v-else
        type="button"
        class="flex w-full flex-col items-center justify-center px-4 py-10 text-center"
        :style="{ minHeight: '132px' }"
        @click="openPicker"
      >
        <span :style="{ color: 'var(--accent-text)' }">{{ working ? '處理中' : '拍照或上傳照片' }}</span>
      </button>
    </div>

    <p v-if="error" class="mt-2 text-sm" :style="{ color: 'var(--danger)' }">{{ error }}</p>
    <p
      v-if="notice"
      role="status"
      class="mt-2 rounded-sm px-3 py-2 text-sm"
      :style="{ background: 'var(--accent-wash)', color: 'var(--on-accent-wash)' }"
    >
      {{ notice }}
    </p>

    <PhotoCropper
      v-if="pending"
      :file="pending"
      @confirm="onCropped"
      @cancel="onCropCancel"
    />

    <div v-if="shown" class="mt-2 flex gap-3">
      <!-- 畫面上的字靠位置就知道是照片；螢幕閱讀器單獨唸按鈕時要說出是哪一張 -->
      <AppButton variant="outline"
        aria-label="更換豆袋照片"
        @click="openPicker"
      >
        更換照片
      </AppButton>
      <AppButton variant="outline"
        aria-label="移除豆袋照片"
        @click="clear"
      >
        移除
      </AppButton>
    </div>
  </div>
</template>
