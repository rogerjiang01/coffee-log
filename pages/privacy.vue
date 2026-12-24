<script setup lang="ts">
// 隱私說明（《02》§3「隱私說明」、《03》§4.31，2026-12-24；Figma 3905:5491）。
//
// 不用登入就能看：入口是註冊頁與設定頁。登入前後是同一頁，差別只有分頁列（app.vue）與沒有上一頁時的去處。
// 全文由 Roger 定稿，**不要順手改字**：資料的用途或儲存的內容變了，先改《02》再改這裡，並更新「最後更新」的日期。

definePageMeta({ screen: 'public' })

/** 全文最後一次修改的日期 */
const UPDATED = '2026-12-24'

const userId = useCurrentUserId()
</script>

<template>
  <!-- 段落標題和設定頁的「帳號」（FormSection）同一種；這裡沒有卡片可以對齊，所以不縮排。
       有分頁列時底部的空白由 app.vue 留；未登入沒有分頁列，自己留 -->
  <main class="mx-auto px-5 pt-10" :class="{ 'pb-12': userId === null }" :style="{ maxWidth: 'var(--content-max)' }">
    <PageHeader title="隱私說明" :back="privacyBackFallback(userId !== null)" />

    <div class="privacy">
      <section>
        <p>Laeta 由 Roger Jiang 個人開發與營運。本頁說明 Laeta 儲存的資料、資料的用途，以及查看與刪除的方式。</p>
        <p>最後更新：{{ pillDate(UPDATED) }}</p>
      </section>

      <section>
        <h2 class="text-heading-l font-medium">儲存的資料</h2>
        <p>帳號：電子郵件與密碼。密碼以無法還原的方式加密，開發者無法得知。</p>
        <p>紀錄：填寫的豆子、器材、沖煮參數、風味、心得筆記、評分與每週記錄目標，以及上傳的豆袋照片。</p>
        <p>使用情形：開啟與儲存紀錄表單的時間、填寫花費的時間、新增紀錄的方式、拍照辨識的次數，以及分享連結的建立與開啟次數。</p>
        <p>登入紀錄：登入的時間、IP 位址與瀏覽器資訊。由 Supabase 自動記錄，用於維持登入狀態與帳號安全。</p>
        <p>錯誤紀錄：發生錯誤的時間、頁面、錯誤訊息與瀏覽器資訊，用於修正問題。</p>
        <p>電子郵件與密碼是建立帳號的必要資料。選填欄位如果留空，不影響其他功能。</p>
      </section>

      <section>
        <h2 class="text-heading-l font-medium">資料的用途</h2>
        <p>提供 Laeta 的功能，包括儲存紀錄、比較前後兩杯與計算每週進度。</p>
        <p>改善 Laeta，並處理錯誤回報。</p>
        <p>製作開發者的作品集。作品集只使用無法辨識個人身分的統計數字，例如紀錄總數與平均填寫時間。如果需要引用個別的紀錄、心得筆記或照片，會先以電子郵件徵求同意。</p>
        <p>資料不會出售，也不會用於廣告。</p>
      </section>

      <section>
        <h2 class="text-heading-l font-medium">可以看到資料的人</h2>
        <p>其他使用者無法看到你的紀錄。如果建立分享連結，取得連結的人都可以看到該筆紀錄與豆袋照片。刪除該筆紀錄後，分享連結會失效。</p>
        <p>開發者可以讀取資料庫的內容，僅用於上述用途。</p>
      </section>

      <section>
        <h2 class="text-heading-l font-medium">使用的外部服務</h2>
        <p>Supabase：儲存帳號、紀錄與照片，位於日本東京。</p>
        <p>Vercel：提供網站主機，位於日本東京。</p>
        <p>Resend：寄送重設密碼的電子郵件。</p>
        <p>Anthropic：辨識豆袋照片上的文字。只有使用拍照辨識時，照片才會傳送至此服務。</p>
        <p>Google Fonts：載入部分字型。</p>
      </section>

      <section>
        <h2 class="text-heading-l font-medium">查看、修改與刪除</h2>
        <p>紀錄、豆子與器材可以隨時在 Laeta 中查看、修改與刪除。</p>
        <p>如果要刪除帳號，或取得資料副本，請以註冊的電子郵件寄信至 <a :href="`mailto:${SUPPORT_EMAIL}`">{{ SUPPORT_EMAIL }}</a>。收到信件後，會在 7 天內完成處理。</p>
        <p>刪除帳號後，備份中的資料最多保留 90 天。</p>
      </section>

      <section>
        <h2 class="text-heading-l font-medium">內容變更</h2>
        <p>如果資料的用途有所變更，會以電子郵件通知。</p>
      </section>
    </div>
  </main>
</template>

<style scoped>
/* 不用卡片：一整頁的文字。區塊之間 --gap-section，區塊裡（標題與段落、段落之間）12px */
.privacy {
  display: flex;
  margin-top: var(--gap-section);
  flex-direction: column;
  gap: var(--gap-section);
}
.privacy section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
/* 16／26：長文的行高比介面文字（16／24）鬆一點 */
.privacy p {
  font-size: var(--text-heading-s);
  line-height: 1.625;
  color: var(--text);
}
.privacy a {
  white-space: nowrap;
  color: var(--accent);
  text-decoration: underline;
}
</style>
