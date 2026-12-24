// 記下使用者遇到的錯誤（utils/clientError.ts、《01》§17）。來源四個：
//
//   vue:error           頁面算繪、事件處理的例外。app.vue 的 NuxtErrorBoundary 接住之後會呼叫這個 hook，
//                       分頁列這些在錯誤邊界外面的元件也走這裡
//   window              error 與 unhandledrejection
//   errorText           對不上、顯示「請截圖回報」的那些
//   error.vue           自己呼叫 reportClientError：伺服器端就出錯的那種，瀏覽器裡沒有事件可以聽

export default defineNuxtPlugin((nuxtApp) => {
  const supabase = useSupabaseClient()
  const userId = useCurrentUserId()
  const router = useRouter()
  const appVersion = useRuntimeConfig().public.appVersion

  setErrorRecorder(createErrorRecorder({
    userId: () => userId.value,
    online: () => navigator.onLine,
    context: () => ({
      route: routePattern(router.currentRoute.value.matched.at(-1)?.path),
      userAgent: navigator.userAgent,
      appVersion: appVersion ? String(appVersion) : null,
    }),
    // 不可以接 .select()：這張表沒有給 authenticated select 權限
    insert: row => supabase.from('client_errors').insert(row as never),
  }))
  onUnknownError(error => reportClientError(error))

  nuxtApp.hook('vue:error', error => reportClientError(error))
  window.addEventListener('error', event => reportClientError(event.error ?? event.message, { uncaught: true }))
  window.addEventListener('unhandledrejection', event => reportClientError(event.reason, { uncaught: true }))
})
