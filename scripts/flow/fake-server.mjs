// 單獨起假 Supabase（stateful），給 iOS 模擬器用（.github/workflows/ios.yml）。模擬器和這台機器共用網路，App 直接連 127.0.0.1。
// 用法：node scripts/flow/fake-server.mjs     結束用 Ctrl-C
import { FLOW_PASSWORD, startFakeSupabase } from '../verify/fake-supabase.mjs'

const PORT = 54332
await startFakeSupabase(PORT, { stateful: true })
console.log(`假 Supabase：http://127.0.0.1:${PORT}，任何電子郵件＋密碼 ${FLOW_PASSWORD} 都能登入`)
