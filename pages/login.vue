<script setup lang="ts">
const supabase = useSupabaseClient()
const user = useSupabaseUser()

// 綠底模式（《03》§2.2「綠底模式」）。掛在 <html> 上，頁面底色與焦點框才會跟著換；
// 離開這一頁時 useHead 會自己把 class 拿掉。
useHead({ htmlAttrs: { class: 'theme-green' } })

// 註冊頁帶過來的電子郵件只用一次。去註冊頁時把這裡填的帶過去，去別的頁面就清掉（密碼不帶）。
// 每一頁讀自己的那一格（useLoginEmail、useSignupEmail、useForgotPasswordEmail），不會讀到帶給別頁的
const loginEmail = useLoginEmail()
const signupEmail = useSignupEmail()
const email = ref(loginEmail.value)
loginEmail.value = ''
onBeforeRouteLeave((to) => { signupEmail.value = to.path === '/signup' ? email.value.trim() : '' })

const password = ref('')
const error = ref('')
// 哪一格沒填好：訊息顯示在那一格的卡片下方，標籤右邊加 circle-alert（表單的列的做法）。其他錯誤（帳密不對、連線）顯示在按鈕上方
const fieldError = ref<{ email?: string, password?: string }>({})
// 那一格的提示（卡片下方與標籤旁的驚嘆號）：一填好就消失，不等下一次按送出（2026-12-15）
watch(email, (v) => { if (v.trim()) fieldError.value = { ...fieldError.value, email: undefined } })
watch(password, (v) => { if (v) fieldError.value = { ...fieldError.value, password: undefined } })
const sending = ref(false)

// 忘記密碼：已經填的電子郵件帶到下一頁。放在記憶體裡，不放在網址裡（網址會留在瀏覽紀錄與伺服器的紀錄裡）
const forgotEmail = useForgotPasswordEmail()

// 已登入者不該停在登入頁
watchEffect(() => {
  if (user.value) navigateTo('/')
})

async function submit() {
  error.value = ''
  fieldError.value = {}

  if (!email.value.trim()) return (fieldError.value = { email: '電子郵件尚未填寫' })
  if (!password.value) return (fieldError.value = { password: '密碼尚未填寫' })

  sending.value = true
  const { error: err } = await supabase.auth.signInWithPassword({
    email: email.value.trim(),
    password: password.value,
  })
  sending.value = false

  if (err) return (error.value = errorText(err))
  await navigateTo('/')
}
</script>

<template>
  <!-- 版面照 Figma 的 login：首圖、綠色漸層、logo、表單（AuthShell） -->
  <AuthShell>
    <h1 class="sr-only">登入</h1>

    <form novalidate @submit.prevent="submit">
      <!-- 每個欄位各自一張單列卡片（2026-11-23，Figma 的 login 新版）：和表單同一個元件（FormCard pill ＋ FormRow），
           左邊欄位名稱、右邊輸入，56px、膠囊形 28px，卡片之間 12px。綠底模式下卡片不畫外框（FormCard）。
           提示字照表單的規則「輸入＋欄位名」，顏色是 --text-muted（帶有必要資訊，《03》§4.1）。
           錯誤照表單的列：標籤右邊 circle-alert，訊息在那張卡片下方（FormNote），輸入框用 aria-describedby 指過去。
           **每個錯誤只有一個圖示**（2026-11-23）：欄位的錯誤圖示在標籤旁，所以卡片下方的訊息不再畫（:icon="false"）；
           不屬於欄位的錯誤（帳密、連線）圖示在訊息前面。綠底上文字是 --danger（coral-50）、圖示是 --danger-icon（coral-200） -->
      <div class="flex flex-col gap-3">
        <FormCard pill>
          <FormRow label="電子郵件" for="email" :error="!!fieldError.email">
            <SheetText
              id="email"
              v-model="email"
              type="email"
              autocomplete="email"
              inputmode="email"
              autocapitalize="off"
              spellcheck="false"
              placeholder="輸入電子郵件"
              :aria-invalid="!!fieldError.email || undefined"
              :aria-describedby="fieldError.email ? 'email-error' : undefined"
            />
          </FormRow>
          <FormNote v-if="fieldError.email" id="email-error" tone="error" :icon="false">{{ fieldError.email }}</FormNote>
        </FormCard>

        <FormCard pill>
          <FormRow label="密碼" for="password" :error="!!fieldError.password">
            <SheetText
              id="password"
              v-model="password"
              type="password"
              autocomplete="current-password"
              placeholder="輸入密碼"
              :aria-invalid="!!fieldError.password || undefined"
              :aria-describedby="fieldError.password ? 'password-error' : undefined"
            />
          </FormRow>
          <FormNote v-if="fieldError.password" id="password-error" tone="error" :icon="false">{{ fieldError.password }}</FormNote>
        </FormCard>
      </div>

      <p v-if="error" role="alert" class="mt-4 flex items-start gap-1.5 text-sm" :style="{ color: 'var(--danger)' }">
        <AlertIcon class="mt-0.5" :style="{ color: 'var(--danger-icon)' }" />
        <span>{{ error }}</span>
      </p>

      <!-- 卡片到按鈕 32px（Figma）。滿寬按鈕 56px、膠囊形（《03》§4.18） -->
      <AppButton block
        type="submit"
        :busy="sending"
        class="mt-8"
      >
        {{ sending ? '登入中' : '登入' }}
      </AppButton>
    </form>

    <!-- 左右各靠一邊；放不下時「忘記密碼」換到下一行，照樣靠右（ml-auto）。
         -mr-5 抵銷文字按鈕的左右內距（20px），字的右緣才會和卡片對齊 -->
    <div class="mt-3 flex flex-wrap items-center justify-between">
      <p class="flex items-center gap-1">
        還沒有帳號嗎？
        <AppButton variant="text" to="/signup">註冊</AppButton>
      </p>
      <AppButton variant="text" to="/forgot-password" class="-mr-5 ml-auto" @click="forgotEmail = email.trim()">忘記密碼</AppButton>
    </div>
  </AuthShell>
</template>
