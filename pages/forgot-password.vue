<script setup lang="ts">
// 忘記密碼（《02》§3、《03》§6.1，2026-12-22）。同一頁三個步驟，一步只做一件事，全程在 Laeta 裡走完，不點信裡的連結：
//   email     填電子郵件，寄出 6 位數的驗證碼
//   code      填驗證碼，填滿 6 位自動驗證。**驗過的當下就是登入狀態**
//   password  設定新密碼，改完直接到總覽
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

// 登入頁帶過來的電子郵件只用一次：留著的話，之後從別的路回到這一頁會和新的進度對不上
const forgotEmail = useForgotPasswordEmail()
const carriedEmail = forgotEmail.value
forgotEmail.value = ''

const email = ref(carriedEmail)
const code = ref('')
const password = ref('')
const showPassword = ref(false)

const step = ref<'email' | 'code' | 'password'>('email')
/** 最近一次寄給誰、什麼時候。按 ‹ 時存下來的進度會清掉，這一份留在記憶體裡，60 秒內才不會重寄 */
const lastSent = useState('password-reset-sent', () => ({ email: '', sentAt: 0 }))

const busy = ref<'send' | 'verify' | 'update' | null>(null)
/** 不屬於欄位的錯誤（步驟一與三） */
const error = ref('')
// 欄位的錯誤：呈現和登入、註冊頁相同（標籤旁的 circle-alert ＋ 卡片下方的訊息），填好就消失
const fieldError = ref<{ email?: string, password?: string }>({})
watch(email, (v) => { if (v.trim()) fieldError.value = { ...fieldError.value, email: undefined } })
watch(password, (v) => {
  const ok = fieldError.value.password === PASSWORD_TOO_SHORT ? v.length >= 6 : v.length > 0
  if (ok) fieldError.value = { ...fieldError.value, password: undefined }
})

/** 步驟二的錯誤。failed 是失敗的那個動作，「再試一次」重做它；驗證碼不對的沒有，要重新輸入 */
const codeError = ref<{ text: string, failed?: 'send' | 'verify' } | null>(null)
// 在第一個逗號之後斷成兩行，和平常的說明一樣是兩行
const codeErrorLines = computed(() => {
  const text = codeError.value?.text ?? ''
  const cut = text.indexOf('，') + 1
  return cut > 0 ? [text.slice(0, cut), text.slice(cut)] : [text]
})
// 驗證沒連上之後又刪掉幾位的話，沒有東西可以再試，換回重新寄送
const canRetry = computed(() => codeError.value?.failed === 'send'
  || (codeError.value?.failed === 'verify' && code.value.length === RESET_CODE_LENGTH))

const heading = ref<HTMLElement | null>(null)
const codeInput = ref<{ focus: () => void } | null>(null)

async function goTo(next: typeof step.value) {
  step.value = next
  await nextTick()
  // 上一步的輸入框已經不在了，焦點要有去處。iOS 不一定會跟著跳出鍵盤
  if (next === 'code') codeInput.value?.focus()
  else if (next === 'password') document.getElementById('new-password')?.focus()
  else heading.value?.focus()
}

// ── 進度 ────────────────────────────────────────────────
const storage = () => localStorage

function saveProgress(verified: boolean) {
  saveResetProgress(storage, { email: email.value, sentAt: lastSent.value.sentAt, verified })
}

/** 讀回進度，回傳有沒有進行中的重設 */
function restore(): boolean {
  const progress = readResetProgress(storage, Date.now())
  if (!shouldResume(progress, carriedEmail)) {
    clearResetProgress(storage)
    return false
  }
  // 整頁載入時 session 沒有 user（伺服器端刪掉了），那時看 claims（和設定頁相同）
  const signedInEmail = (session.value as { user?: { email?: string } } | null)?.user?.email ?? user.value?.email
  email.value = progress.email
  lastSent.value = { email: progress.email, sentAt: progress.sentAt }
  step.value = isVerifiedFor(progress, signedInEmail) ? 'password' : 'code'
  return true
}

// 伺服器讀不到 localStorage，不知道要畫哪一步：整頁載入時先不顯示內容，掛載後讀到進度才顯示，
// 不會先閃過步驟一。站內導覽（從登入頁過來）沒有對不上的問題，直接讀
const hydrating = import.meta.server || useNuxtApp().isHydrating
const ready = ref(!hydrating)
let resuming = hydrating ? false : restore()

// 重新寄送的倒數
const now = ref(Date.now())
const waitSeconds = computed(() => resendSeconds(lastSent.value.sentAt, now.value))
let timer: number | undefined

onMounted(async () => {
  if (!ready.value) resuming = restore()
  if (userId.value && !resuming) {
    navigateTo('/', { replace: true })
    return
  }
  ready.value = true
  now.value = Date.now()
  timer = window.setInterval(() => { now.value = Date.now() }, 1000)
  if (step.value === 'code') await goTo('code')
})
onBeforeUnmount(() => window.clearInterval(timer))

// ── 步驟一、二：寄送 ──────────────────────────────────────
/** 寄出一組驗證碼。成功回 null，失敗回錯誤訊息 */
async function requestCode(): Promise<string | null> {
  busy.value = 'send'
  const address = email.value
  try {
    const { error: err } = await supabase.auth.resetPasswordForEmail(address)
    if (err) return errorText(err)
    now.value = Date.now()
    // 等回應的時候還打得了字：之後一律用真的寄出去的那一個
    email.value = address
    lastSent.value = { email: address, sentAt: now.value }
    // 新的一組寄出之後，手上那一組就失效了
    code.value = ''
    saveProgress(false)
    return null
  }
  catch (e) {
    return errorText(e)
  }
  finally {
    busy.value = null
  }
}

async function submitEmail() {
  if (busy.value) return
  error.value = ''
  fieldError.value = {}

  email.value = email.value.trim()
  if (!email.value) return (fieldError.value = { email: '電子郵件尚未填寫' })

  // 剛寄過同一個電子郵件（按 ‹ 回來又按了一次）：不重寄，倒數接著走
  now.value = Date.now()
  if (isRecentlySent(lastSent.value, email.value, now.value)) saveProgress(false)
  else {
    const failed = await requestCode()
    if (failed) return (error.value = failed)
  }
  codeError.value = null
  await goTo('code')
}

async function resend() {
  if (busy.value) return
  const failed = await requestCode()
  codeError.value = failed ? { text: failed, failed: 'send' } : null
  codeInput.value?.focus()
}

/** ‹ 回步驟一，電子郵件留著。驗證、寄送還在進行時不回去：驗證成功的當下就是登入狀態了 */
async function backToEmail() {
  if (busy.value) return
  clearResetProgress(storage)
  codeError.value = null
  code.value = ''
  await goTo('email')
}

// ── 步驟二：驗證 ─────────────────────────────────────────
async function verify() {
  if (busy.value || code.value.length < RESET_CODE_LENGTH) return
  codeError.value = null
  busy.value = 'verify'
  try {
    const { error: err } = await supabase.auth.verifyOtp({ email: email.value, token: code.value, type: 'recovery' })
    if (err?.code === 'otp_expired') {
      code.value = ''
      codeError.value = { text: errorText(err) }
    }
    else if (err) codeError.value = { text: errorText(err), failed: 'verify' }
    else {
      // 驗證碼已經用掉了：先記下來，頁面重新載入時才會直接到步驟三，不會要他再填一次
      saveProgress(true)
      lastSent.value = { email: '', sentAt: 0 }
      code.value = ''
      await goTo('password')
      return
    }
  }
  catch (e) {
    codeError.value = { text: errorText(e), failed: 'verify' }
  }
  finally {
    busy.value = null
  }
  codeInput.value?.focus()
}

function retry() {
  if (codeError.value?.failed === 'send') void resend()
  else void verify()
}

// ── 步驟三：更新密碼 ───────────────────────────────────────
async function updatePassword() {
  if (busy.value) return
  error.value = ''
  fieldError.value = {}

  if (!password.value) return (fieldError.value = { password: NEW_PASSWORD_EMPTY })
  if (password.value.length < 6) return (fieldError.value = { password: PASSWORD_TOO_SHORT })

  busy.value = 'update'
  try {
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
  <!-- 版面在 AuthStepShell。間距照 Figma：頁首到標題、說明到輸入框、輸入框到按鈕都是 32px，標題到說明 12px -->
  <AuthStepShell>
    <template #back>
      <div v-if="step !== 'password'" :class="ready ? '' : 'invisible'">
        <BackButton v-if="step === 'email'" to="/login" label="返回" />
        <!-- 回步驟一是同一頁裡的事，不是連結。外觀與圖示同 BackButton -->
        <button v-else type="button" class="header-icon-button" aria-label="返回" @click="backToEmail">
          <svg
            width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"
            fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
          >
            <path d="M15.5 4 7.5 12l8 8" />
          </svg>
        </button>
      </div>
    </template>

    <div :class="ready ? '' : 'invisible'">
      <template v-if="step === 'email'">
        <div class="text-center">
          <h1 ref="heading" tabindex="-1" class="text-display-m font-medium outline-none">重設密碼</h1>
          <p class="mt-3 text-heading-s">請輸入註冊時使用的電子郵件。</p>
        </div>

        <form key="email" class="mt-8" novalidate @submit.prevent="submitEmail">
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
      </template>

      <template v-else-if="step === 'code'">
        <div class="text-center">
          <h1 class="text-display-m font-medium">輸入驗證碼</h1>
          <p class="mt-3 text-heading-s">請輸入寄到以下電子郵件的 6 位數字。</p>
          <p class="text-heading-s font-medium wrap-anywhere">{{ email }}</p>
        </div>

        <!-- 沒有送出按鈕：填滿 6 位自動驗證。表單留著是給鍵盤的 Enter（沒連上時再試一次） -->
        <form key="code" class="mt-8" novalidate @submit.prevent="verify">
          <ResetCodeInput
            ref="codeInput"
            v-model="code"
            :busy="busy === 'verify'"
            :invalid="!!codeError && !codeError.failed"
            describedby="reset-code-message"
            @complete="verify"
          />

          <!-- 訊息區固定兩行高：說明、驗證中、錯誤在同一個位置互換，下面的東西不跟著跳 -->
          <div id="reset-code-message" role="status" class="code-message">
            <template v-if="busy === 'verify'">驗證中</template>
            <template v-else-if="codeError">
              <span
                v-for="(line, i) in codeErrorLines" :key="i"
                class="flex items-center justify-center gap-1.5" :style="{ color: 'var(--danger)' }"
              >
                <AlertIcon v-if="i === 0" :style="{ color: 'var(--danger-icon)' }" />
                <span class="min-w-0">{{ line }}</span>
              </span>
            </template>
            <!-- Supabase 不會說這個信箱有沒有註冊，所以不能寫「已寄出」 -->
            <template v-else>
              <span class="block">如果未收到，請檢查垃圾郵件，</span>
              <span class="block">並確認此電子郵件已註冊 Laeta。</span>
            </template>
          </div>

          <div class="code-action">
            <AppButton v-if="canRetry" variant="text" :busy="busy !== null" @click="retry">再試一次</AppButton>
            <p v-else-if="waitSeconds > 0" class="text-sm tabular-nums" :style="{ color: 'var(--text-muted)' }">
              {{ waitSeconds }} 秒後可重新寄送
            </p>
            <AppButton v-else variant="text" :busy="busy !== null" @click="resend">
              {{ busy === 'send' ? '寄送中' : '重新寄送' }}
            </AppButton>
          </div>
        </form>
      </template>

      <template v-else>
        <div class="text-center">
          <h1 class="text-display-m font-medium">設定新密碼</h1>
          <p class="mt-3 text-heading-s">更新後，其他裝置需要重新登入。</p>
        </div>

        <form key="password" class="mt-8" novalidate @submit.prevent="updatePassword">
          <!-- 給密碼管理看的帳號：沒有它，手機會把新密碼存成沒有帳號的一筆，或更新到別的帳號 -->
          <input
            type="text" name="username" autocomplete="username" :value="email"
            readonly tabindex="-1" aria-hidden="true" class="sr-only"
          >

          <FormCard pill>
            <FormRow label="新密碼" for="new-password" :error="!!fieldError.password">
              <SheetText
                id="new-password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                autocomplete="new-password"
                autocapitalize="off"
                spellcheck="false"
                placeholder="輸入新密碼"
                :aria-invalid="!!fieldError.password || undefined"
                aria-describedby="new-password-note"
              />
            </FormRow>
          </FormCard>
          <!-- 說明和「顯示密碼」同一列，所以不用卡片下方的 footer，自己排（間距、內距和 footer 相同） -->
          <div class="password-note card-pad-x">
            <FormNote v-if="fieldError.password" id="new-password-note" tone="error" :icon="false" class="min-w-0 flex-1">{{ fieldError.password }}</FormNote>
            <FormNote v-else id="new-password-note" class="min-w-0 flex-1">至少 6 個字元</FormNote>
            <!-- mousedown 擋掉：按的時候焦點留在輸入框，鍵盤不收 -->
            <button type="button" class="password-toggle" @mousedown.prevent @click="showPassword = !showPassword">
              {{ showPassword ? '隱藏密碼' : '顯示密碼' }}
            </button>
          </div>

          <p v-if="error" role="alert" class="mt-4 flex items-start gap-1.5 text-sm" :style="{ color: 'var(--danger)' }">
            <AlertIcon class="mt-0.5" :style="{ color: 'var(--danger-icon)' }" />
            <span>{{ error }}</span>
          </p>

          <AppButton block type="submit" :busy="busy === 'update'" class="mt-8">
            {{ busy === 'update' ? '更新中' : '更新密碼' }}
          </AppButton>
        </form>
      </template>
    </div>
  </AuthStepShell>
</template>

<style scoped>
/* 至少兩行高。很長的錯誤（對不上的原文）會超過兩行，照樣長高，不裁掉 */
.code-message {
  min-height: calc(2 * var(--text-body-m) * var(--text-body-m--line-height));
  margin-top: 6px;
  text-align: center;
  font-size: var(--text-body-m);
  line-height: var(--text-body-m--line-height);
  color: var(--text-muted);
}
.code-action {
  display: flex;
  min-height: var(--touch-min);
  margin-top: 4px;
  align-items: center;
  justify-content: center;
}
.password-note {
  display: flex;
  margin-top: 6px;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
/* 看起來是一行 14/22 的字，可以點的範圍往外撐到 44px 高。往下多撐一點，才不會蓋到上面的輸入框 */
.password-toggle {
  position: relative;
  flex-shrink: 0;
  font-size: var(--text-body-m);
  line-height: var(--text-body-m--line-height);
  color: var(--accent-text);
  -webkit-tap-highlight-color: transparent;
}
.password-toggle::before {
  position: absolute;
  inset: -6px -12px -16px;
  content: "";
}
.password-toggle:active {
  color: var(--accent-text-active);
}
</style>
