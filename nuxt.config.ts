import tailwindcss from '@tailwindcss/vite'

// 專案沒有裝 @types/node，process.env 沒有型別
const env = (process as unknown as { env: Record<string, string | undefined> }).env

// App 版（Capacitor，2026-12-24）：同一份程式打包成靜態檔放進 App，`pnpm build:app` 會設這個變數。
// **沒有設定時就是網頁版**，下面每一個 isApp 的分支都要是網頁版原本的值（tests/unit/app-target.test.mjs）。
const isApp = env.LAETA_TARGET === 'app'

// 連結預覽（2026-12-24，《02》§3「連結預覽」）：把網址貼到聊天室時出現的說明與圖。
const DESCRIPTION = '用自己的文字，重現每一杯手沖咖啡'

export default defineNuxtConfig({
  compatibilityDate: '2025-08-31',
  devtools: { enabled: true },

  // App 裡沒有伺服器：全部在裝置上算繪。產物另外放，不蓋掉網頁版的 .nuxt/ 與 .output/（驗證工具會沿用它們）
  ssr: !isApp,
  ...(isApp && {
    buildDir: '.nuxt-app',
    nitro: { output: { dir: '.output-app' } },
    // 程式載入之前的畫面：只有開場的深綠底色，不會白閃
    spaLoadingTemplate: 'assets/app/loading.html',
    // 外殼的程式放在 native/，不放 plugins/（那裡網頁版也會載入）。排在 supabase 模組之前（它是 -20）
    plugins: [{ src: '~/native/plugins/auth-storage.client.ts', mode: 'client' as const, order: -30 }],
  }),
  appConfig: {
    // 分享連結的網域。空的就用目前的網域（網頁版：正式站、預覽網址、本機都對）；
    // App 的網域是 capacitor://localhost，要寫死正式站
    shareOrigin: isApp ? 'https://laeta.tw' : '',
  },

  modules: [
    '@nuxtjs/supabase',
    // 開發用的頁面：只在 nuxt dev 時加進路由，正式 build 沒有這些路由（不只是藏起來，是根本不存在）。
    // 檔案放在 dev/ 而不是 pages/：放在 pages/ 的話 build 一定會掃進去。
    // tests/unit/dev-corners.test.mjs 檢查這裡的條件，以及 build 之後的伺服器程式裡沒有 /dev/corners。
    (_options, nuxt) => {
      if (!nuxt.options.dev) return
      nuxt.hook('pages:extend', (pages) => {
        // 轉角形狀的調整頁（2026-11-19）
        pages.push({ name: 'dev-corners', path: '/dev/corners', file: `${nuxt.options.rootDir}/dev/corners.vue` })
      })
    },
    // 分享頁留在網頁版：App 沒有這個路由（照片網址要靠伺服器，而且看的人不一定有 App）
    (_options, nuxt) => {
      if (!isApp) return
      nuxt.hook('pages:extend', (pages) => {
        pages.splice(0, pages.length, ...pages.filter(page => !page.path.startsWith('/s/')))
      })
    },
  ],

  experimental: {
    // dev 啟動時每次噴五筆 #app-manifest 的 pre-transform error。
    // appManifest 是給 payload 快取與 route rules 用的，本專案兩者都沒用到
    // （沒有 routeRules、沒有 prerender、資料一律在 onMounted 現查），
    // 關掉沒有損失。
    appManifest: false,
  },

  runtimeConfig: {
    public: {
      // commit 短碼，記錯誤時一起存（utils/clientError.ts）。Vercel 建置時才有這個變數，本機是空字串
      appVersion: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? '',
    },
  },

  css: ['~/assets/css/main.css'],

  vite: {
    plugins: [tailwindcss()],
  },

  supabase: {
    // 專案沒有產 database.types.ts，模組每次啟動都會警告一次。
    // 明講關掉，而不是留著警告——目前型別本來就是 unknown，
    // 關掉沒有少掉任何保護，只是把「還沒做」寫清楚。
    // 之後若要真的補上：supabase gen types typescript > types/database.types.ts，
    // 那會一併解決各處 `as unknown as` 與 `as never` 的轉型。
    types: false,

    // 登入狀態放哪裡：網頁版放 cookie（伺服器算繪要讀得到）。App 沒有伺服器，cookie 在 WKWebView 裡也不保證留得住，
    // 改由 supabase-js 存：預設是 localStorage，外殼會換成裝置的安全儲存區
    useSsrCookies: !isApp,

    // 階段 2 起恢復模組預設的自動導向：未登入者一律導向 /login。
    // exclude 需自行加上 /signup，否則還沒有帳號的人會被導走、無法註冊。
    // /forgot-password 同理：忘記密碼的人還沒登入（《02》§3）。
    // /privacy 是隱私說明：註冊之前就要看得到（《02》§3）。
    // /s/* 是分享頁（《02》§7.2）：朋友不論有沒有登入都能看。
    // 模組把 * 換成 .*，所以 '/s/*' 只放行 /s/ 底下，不會放行其他路徑。
    redirectOptions: {
      login: '/login',
      callback: '/confirm',
      exclude: ['/signup', '/forgot-password', '/privacy', '/s/*'],
    },

    cookieOptions: {
      // 模組預設只有 8 小時，時間到就得重新登入。這是個人紀錄工具，
      // 沒有理由讓使用者每天重登，改為 30 天。
      maxAge: 60 * 60 * 24 * 30,
      sameSite: 'lax',
      // 正式環境走 HTTPS，維持 true。開發環境在下方的 $development 覆寫成
      // false：若用手機連區網 IP（http://192.168.x.x）測試，瀏覽器會直接
      // 丟棄 Secure cookie，於是每次回來都要重新登入。
      secure: true,
    },
  },

  // Nuxt 的環境覆寫，只影響 nuxt dev
  $development: {
    supabase: {
      cookieOptions: { secure: false },
      // 開發用的頁面（上面 modules 裡加的）不需要登入。和上面的 exclude 合併成一份（defu 會串接陣列）；
      // login、callback 是型別要求的，值和上面相同
      redirectOptions: { login: '/login', callback: '/confirm', exclude: ['/dev/*'] },
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'zh-Hant-TW' },
      title: 'Laeta',
      // viewport-fit=cover（2026-11-25）：頁面鋪到 iPhone 的 home indicator、瀏海底下，
      // env(safe-area-inset-*) 才有值。沒有它的話安全區一律是 0——加到主畫面全螢幕開啟時，
      // 分頁列壓在底部的橫線上，幾乎點不到。鋪過去之後由各處自己避開（main.css 的 body、浮層，
      // tokens.css 的 --tab-bar-bottom）。Nuxt 的預設只有前兩項
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      // theme_color 決定手機瀏覽器的網址列底色，以及獨立視窗的狀態列。
      // 值必須與 manifest 一致，兩邊都取自 --accent（green-500）。
      // 這裡不能寫 var(--accent)：meta 與 manifest 都不吃 CSS 變數。
      meta: [
        { name: 'theme-color', content: '#516e41' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        { name: 'apple-mobile-web-app-title', content: 'Laeta' },
        // 連結預覽：寫在這裡，每一頁（含分享頁 /s/）伺服器送出的 HTML 都有——聊天軟體不執行 JavaScript。
        // 分享頁沿用同一組，不放個別紀錄的內容。**不要加 og:url**：每一頁都一樣的話，分享頁會被當成首頁。
        // 圖要寫完整網址，由 scripts/og-image.mjs 產生；換圖要換版本目錄，聊天軟體會記住抓過的圖
        { name: 'description', content: DESCRIPTION },
        { property: 'og:title', content: 'Laeta 手沖咖啡紀錄' },
        { property: 'og:description', content: DESCRIPTION },
        { property: 'og:site_name', content: 'Laeta' },
        { property: 'og:type', content: 'website' },
        { property: 'og:locale', content: 'zh_TW' },
        { property: 'og:image', content: 'https://laeta.tw/brand/v2/og.jpg' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: 'Laeta' },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
      link: [
        // 加到主畫面後以獨立視窗開啟，不帶瀏覽器 UI（display: standalone）。
        // 這一輪只做安裝與外觀，沒有 Service Worker，因此不具離線能力。
        { rel: 'manifest', href: '/manifest.webmanifest' },
        // iOS 加到主畫面時會去要 apple-touch-icon.png。沒有這個檔的話
        // 請求會落到 SPA 路由上，dev console 每次都跟著噴 Vue Router 警告。
        // 根目錄的那兩張（/apple-touch-icon.png、/favicon-32.png）因此要留著，內容和這裡的相同。
        // 圖示由 scripts/app-icons.mjs 從 design/ 產生；換圖示時路徑的 v2 往上加，manifest 跟著改。
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/icons/v2/favicon-32.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/v2/apple-touch-icon.png' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        // 內文字體：台北黑體 300／400／700，自己放（《03》§8）。
        // 這份樣式表只有 @font-face（324 條），由 scripts/slice-fonts.py 產生。
        // 用 <link> 而不是併進 main.css：Nuxt 會把全站 CSS 寫進每一頁的 HTML，
        // 併進去的話這 330 KB 每開一頁都要重新下載；獨立成檔可以快取（vercel.json 設了一年）。
        // 路徑裡的 v1 是字型檔的版本，重切字型時要跟著改。
        { rel: 'stylesheet', href: '/fonts/taipei-sans/v1/fonts.css' },
        {
          rel: 'stylesheet',
          // 只載入 Noto Sans TC 的 500：Medium（font-medium、標題）用它，
          // 也補台北黑體沒有的字。display=swap 對應《03-介面規範》第 8 節。
          href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@500&display=swap',
        },
      ],
    },
  },

  vue: {
    compilerOptions: {
      // cropperjs v2 的元素是 Web Components（cropper-canvas、cropper-image、
      // cropper-selection…），不是 Vue 元件。沒有這一行，Vue 會把它們當成
      // 找不到的元件並在 console 警告，還會嘗試解析它們的屬性。
      // 用前綴比對而不是逐一列名：cropperjs 升版新增元素時不必回來改這裡。
      isCustomElement: tag => tag.startsWith('cropper-'),
    },
  },

  typescript: {
    strict: true,
    // tests/ 用 Node 內建的型別剝除直接跑 .ts，import 需要帶副檔名。
    // 開這個選項才能同時讓測試受 typecheck 保護，而不是把 tests/ 排除掉。
    tsConfig: {
      compilerOptions: {
        allowImportingTsExtensions: true,
      },
      // pnpm ios:sync 會把打包好的網頁放進 ios/：那是壓縮過的程式，不是原始碼，掃進去會蓋掉 $fetch 的型別
      exclude: ['../ios'],
    },
  },
})
