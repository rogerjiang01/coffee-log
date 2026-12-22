<script setup lang="ts">
// 忘記密碼（《02》§3、《03》§6.1，2026-12-22）。同一頁兩個步驟，全程在 Laeta 裡走完，不點信裡的連結：
//   一  填電子郵件，寄出 6 位數的驗證碼
//   二  填驗證碼與新密碼。驗證碼驗過的當下就是登入狀態，改完密碼直接到總覽
//
// **不能照抄登入、註冊頁「已登入就導到 /」的 watchEffect**：verifyOtp 成功時 user 就有值了，
// 會在密碼更新之前被導走。這裡只在**到達時**判斷一次：已登入、而且沒有進行中的重設，才導到 /。
//
// 進度（電子郵件、寄出時間、是否已驗證）存在 localStorage，理由與規則在 utils/passwordReset.ts。

const supabase = useSupabaseClient()
const session = useSupabaseSession()
const user = useSupabaseUser()
const userId = useCurrentUserId()

// 綠底模式（《03》§2.2「綠底模式」），和登入、註冊頁相同
useHead({ htmlAttrs: { class: 'theme-green' } })

const forgotEmail = useForgotPasswordEmail()
const email = ref(forgotEmail.value)
const code = ref('')
const password = ref('')

const step = ref<'email' | 'code'>('email')
const sentAt = ref(0)
/** 驗證碼驗過了：已經用掉，不能再驗一次。收起那一格，再按一次只更新密碼 */
const verified = ref(false)

const busy = ref<'send' | 'update' | null>(null)
const error = ref('')
// 欄位的錯誤：呈現和登入、註冊頁相同（標籤旁的 circle-alert ＋ 卡片下方的訊息），填好就消失
const fieldError = ref<{ email?: string, code?: string, password?: string }>({})
watch(email, (v) => { if (v.trim()) fieldError.value = { ...fieldError.value, email: undefined } })
watch(code, (v) => {
  // 「驗證碼為 6 位數字」要到 6 位才算填好；驗證失敗的，改了就算
  const ok = fieldError.value.code === RESET_CODE_INCOMPLETE ? v.length === RESET_CODE_LENGTH : v.length > 0
  if (ok) fieldError.value = { ...fieldError.value, code: undefined }
})
watch(password, (v) => {
  const ok = fieldError.value.password === PASSWORD_TOO_SHORT ? v.length >= 6 : v.length > 0
  if (ok) fieldError.value = { ...fieldError.value, password: undefined }
})

// ── 進度 ────────────────────────────────────────────────
const storage = () => localStorage

function saveProgress() {
  saveResetProgress(storage, { email: email.value, sentAt: sentAt.value, verified: verified.value })
}

/** 讀回進度，回傳有沒有進行中的重設 */
function restore(): boolean {
  const progress = readResetProgress(storage, Date.now())
  if (!progress) return false
  // 整頁載入時 session 沒有 user（伺服器端刪掉了），那時看 claims（和設定頁相同）
  const signedInEmail = (session.value as { user?: { email?: string } } | null)?.user?.email ?? user.value?.email
  email.value = progress.email
  sentAt.value = progress.sentAt
  verified.value = isVerifiedFor(progress, signedInEmail)
  step.value = 'code'
  return true
}

// 伺服器讀不到 localStorage，不知道要畫哪一步：整頁載入時先不顯示表單，掛載後讀到進度才顯示，
// 不會先閃過步驟一。站內導覽（從登入頁過來）沒有對不上的問題，直接讀
const hydrating = import.meta.server || useNuxtApp().isHydrating
const ready = ref(!hydrating)
let resuming = hydrating ? false : restore()

// 重新寄送的倒數
const now = ref(Date.now())
const waitSeconds = computed(() => resendSeconds(sentAt.value, now.value))
let timer: number | undefined

onMounted(() => {
  if (!ready.value) resuming = restore()
  if (userId.value && !resuming) {
    navigateTo('/', { replace: true })
    return
  }
  ready.value = true
  now.value = Date.now()
  timer = window.setInterval(() => { now.value = Date.now() }, 1000)
})
onBeforeUnmount(() => window.clearInterval(timer))

// ── 寄送 ────────────────────────────────────────────────
async function send() {
  if (busy.value) return
  error.value = ''
  fieldError.value = {}

  email.value = email.value.trim()
  if (!email.value) return (fieldError.value = { email: '電子郵件尚未填寫' })

  busy.value = 'send'
  try {
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.value)
    if (err) return (error.value = errorText(err))
    // 新的一組寄出之後，手上那一組就失效了
    code.value = ''
    verified.value = false
    sentAt.value = now.value = Date.now()
    step.value = 'code'
    saveProgress()
  }
  catch (e) {
    error.value = errorText(e)
  }
  finally {
    busy.value = null
  }
}

/** 更換電子郵件：回步驟一。已經驗過的話那個帳號是登入狀態，一起登出（只登出這台裝置） */
async function changeEmail() {
  if (busy.value) return
  clearResetProgress(storage)
  if (verified.value) await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  error.value = ''
  fieldError.value = {}
  code.value = ''
  password.value = ''
  verified.value = false
  step.value = 'email'
}

// ── 更新密碼 ─────────────────────────────────────────────
function onCodeInput(event: Event) {
  // 注音等輸入法還在組字時不動它，組完會再來一次
  if ((event as InputEvent).isComposing) return
  const input = event.target as HTMLInputElement
  const cleaned = cleanResetCode(input.value)
  // 直接改回輸入框：整理完的值可能和上一次一樣（6 位之後再打一個字），Vue 不會重畫，框裡會留著多打的字
  if (cleaned !== input.value) input.value = cleaned
  code.value = cleaned
}

async function updatePassword() {
  if (busy.value) return
  error.value = ''
  fieldError.value = {}

  if (!verified.value) {
    if (!code.value) return (fieldError.value = { code: RESET_CODE_EMPTY })
    if (code.value.length < RESET_CODE_LENGTH) return (fieldError.value = { code: RESET_CODE_INCOMPLETE })
  }
  if (!password.value) return (fieldError.value = { password: NEW_PASSWORD_EMPTY })
  if (password.value.length < 6) return (fieldError.value = { password: PASSWORD_TOO_SHORT })

  busy.value = 'update'
  try {
    if (!verified.value) {
      const { error: err } = await supabase.auth.verifyOtp({ email: email.value, token: code.value, type: 'recovery' })
      if (err) {
        if (err.code === 'otp_expired') fieldError.value = { code: errorText(err) }
        else error.value = errorText(err)
        return
      }
      // 驗證碼已經用掉了：先記下來，下面失敗或頁面重新載入時才不會要他再填一次
      verified.value = true
      saveProgress()
    }

    const { error: err } = await supabase.auth.updateUser({ password: password.value })
    if (err) {
      if (err.code === 'same_password' || err.code === 'weak_password') fieldError.value = { password: errorText(err) }
      else error.value = errorText(err)
      return
    }

    // 其他裝置登出。失敗不影響結果：密碼已經改好了
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
    clearResetProgress(storage)
    await navigateTo('/', { replace: true })
  }
  catch (e) {
    error.value = errorText(e)
  }
  finally {
    busy.value = null
  }
}
</script>

<template>
  <!-- 沿用登入、註冊頁的版面（AuthShell）。標題看得到，字級同註冊頁的「確認信寄出了」。
       欄位、錯誤的呈現、間距和登入頁相同，理由寫在 login.vue -->
  <AuthShell>
    <div :class="ready ? '' : 'invisible'">
      <template v-if="step === 'email'">
        <h1 class="text-display-s font-medium">重設密碼</h1>
        <p class="mt-4">請輸入註冊時使用的電子郵件，驗證碼會寄到這個信箱。</p>

        <form key="email" class="mt-8" novalidate @submit.prevent="send">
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

          <p v-if="error" role="alert" class="mt-4 flex items-start gap-1.5 text-sm" :style="{ color: 'var(--danger)' }">
            <AlertIcon class="mt-0.5" :style="{ color: 'var(--danger-icon)' }" />
            <span>{{ error }}</span>
          </p>

          <AppButton block type="submit" :busy="busy === 'send'" class="mt-8">
            {{ busy === 'send' ? '寄送中' : '寄送驗證碼' }}
          </AppButton>
        </form>

        <!-- 負的外距抵銷文字按鈕的左右內距（20px），字才會和卡片的邊對齊 -->
        <div class="mt-3">
          <AppButton variant="text" to="/login" class="-ml-5" @click="clearResetProgress(storage)">去登入</AppButton>
        </div>
      </template>

      <template v-else>
        <!-- 驗證碼已經驗過（更新密碼那一步失敗，或驗過之後重新載入）：只剩新密碼要填 -->
        <h1 class="text-display-s font-medium">{{ verified ? '重設密碼' : '輸入驗證碼' }}</h1>
        <!-- Supabase 不會說這個信箱有沒有註冊，所以不能寫「已寄出」 -->
        <p v-if="!verified" class="mt-4 wrap-anywhere">
          如果 {{ email }} 已註冊 Laeta，驗證碼會寄到這個信箱。如果未收到，請檢查垃圾郵件。
        </p>

        <form key="code" class="mt-8" novalidate @submit.prevent="updatePassword">
          <!-- 給密碼管理看的帳號：沒有它，手機會把新密碼存成沒有帳號的一筆，或更新到別的帳號 -->
          <input
            type="text" name="username" autocomplete="username" :value="email"
            readonly tabindex="-1" aria-hidden="true" class="sr-only"
          >

          <div class="flex flex-col gap-3">
            <FormCard v-if="!verified" pill>
              <FormRow label="驗證碼" for="reset-code" :error="!!fieldError.code">
                <SheetText
                  id="reset-code"
                  v-model="code"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  placeholder="輸入驗證碼"
                  :aria-invalid="!!fieldError.code || undefined"
                  :aria-describedby="fieldError.code ? 'reset-code-error' : undefined"
                  @input="onCodeInput"
                />
              </FormRow>
              <FormNote v-if="fieldError.code" id="reset-code-error" tone="error" :icon="false">{{ fieldError.code }}</FormNote>
            </FormCard>

            <FormCard pill>
              <FormRow label="新密碼" for="new-password" :error="!!fieldError.password">
                <SheetText
                  id="new-password"
                  v-model="password"
                  type="password"
                  autocomplete="new-password"
                  placeholder="輸入新密碼"
                  :aria-invalid="!!fieldError.password || undefined"
                  :aria-describedby="fieldError.password ? 'new-password-error' : 'new-password-hint'"
                />
              </FormRow>
              <FormNote v-if="fieldError.password" id="new-password-error" tone="error" :icon="false">{{ fieldError.password }}</FormNote>
              <FormNote v-else id="new-password-hint">至少 6 個字元</FormNote>
            </FormCard>
          </div>

          <p v-if="error" role="alert" class="mt-4 flex items-start gap-1.5 text-sm" :style="{ color: 'var(--danger)' }">
            <AlertIcon class="mt-0.5" :style="{ color: 'var(--danger-icon)' }" />
            <span>{{ error }}</span>
          </p>

          <AppButton block type="submit" :busy="busy === 'update'" class="mt-8">
            {{ busy === 'update' ? '更新中' : '更新密碼' }}
          </AppButton>
        </form>

        <div class="mt-3 flex flex-wrap items-center justify-between">
          <!-- 驗過之後不需要新的驗證碼，不顯示「重新寄送」 -->
          <AppButton
            v-if="!verified"
            variant="text"
            class="-ml-5 tabular-nums"
            :busy="busy === 'send'"
            :disabled="waitSeconds > 0"
            @click="send"
          >
            <template v-if="busy === 'send'">寄送中</template>
            <template v-else>重新寄送<template v-if="waitSeconds > 0">（{{ waitSeconds }} 秒）</template></template>
          </AppButton>
          <AppButton variant="text" class="-mr-5 ml-auto" @click="changeEmail">更換電子郵件</AppButton>
        </div>
      </template>
    </div>
  </AuthShell>
</template>
