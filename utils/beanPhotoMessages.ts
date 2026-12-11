// 拍豆袋自動填欄位（V2）：使用者看得到的訊息與按鈕。前端與伺服器共用這一份。
//
// 伺服器（server/utils/beanPhotoRead.ts）回錯誤時帶 reason、message、action；
// offline 只有前端用：送出前就判斷離線，立刻顯示，不等逾時（Roger 2026-12-10）。
// 寫法是系統陳述的口吻，不口語、不擬人、沒有錯誤代碼；用詞見《04》六「拍豆袋自動填欄位」。

/**
 * 錯誤要配的按鈕。伺服器直接告訴前端，前端不用自己再對一次 reason：
 *   retry：連線類，照片不變、再送一次（「重試」）
 *   retake：照片類，換一張照片（「重新拍攝」）
 *   null：不配按鈕。只有登入逾時：app 的登入檢查會把人帶到登入頁
 */
export type BeanPhotoAction = 'retry' | 'retake'

export const BEAN_PHOTO_ACTION_LABELS: Record<BeanPhotoAction, string> = {
  retry: '重試',
  retake: '重新拍攝',
}

export const BEAN_PHOTO_ERRORS = {
  /** 前端用：送出前判斷離線（navigator.onLine）。伺服器不會回這個 */
  offline: { status: 0, message: '無法連線，請確認網路後重試。', action: 'retry' },
  /** 模型服務連不上、超時、過載，或金鑰沒設定 */
  service_unavailable: { status: 503, message: '辨識服務暫時無法使用，請稍後再試。', action: 'retry' },
  /** 模型判斷照片上不是咖啡豆的包裝 */
  not_bean_bag: { status: 422, message: '照片中未偵測到咖啡豆包裝，請拍攝豆袋上印有資訊的一面。', action: 'retake' },
  /** 是豆袋，但一個欄位都讀不出來（太糊、太暗、太遠） */
  nothing_read: { status: 422, message: '無法辨識照片中的文字，請在光線充足處靠近重新拍攝。', action: 'retake' },
  // 以下是伺服器的防護，正常使用時不會出現：app 送出前已經轉成 WebP 或 JPEG、壓縮過，
  // 第 4 張之後介面也不再顯示辨識按鈕（Roger 2026-12-10）
  /** 格式不是 JPEG、PNG、WebP、GIF。訊息只寫使用者認得的兩種（Roger 2026-12-10） */
  // 前端壓縮時瀏覽器解不開照片（例如不是 Safari 的 HEIC）也用這一句（utils/image.ts，2026-12-11）
  unsupported_photo: { status: 415, message: '不支援此照片格式，請上傳 JPEG 或 PNG 檔案。', action: 'retake' },
  photo_too_large: { status: 413, message: '照片檔案過大，總大小上限為 4 MB。', action: 'retake' },
  too_many_photos: { status: 400, message: '照片數量超過上限，一次最多 4 張。', action: 'retake' },
  no_photo: { status: 400, message: '未收到照片，請重新選擇照片。', action: 'retake' },
  /** 沒登入或登入過期。這支 API 會花錢，匿名的人不能呼叫 */
  not_signed_in: { status: 401, message: '登入已逾時，請重新登入。', action: null },
} as const satisfies Record<string, { status: number, message: string, action: BeanPhotoAction | null }>

export type BeanPhotoErrorReason = keyof typeof BEAN_PHOTO_ERRORS

/**
 * 照片含手寫文字時，和欄位一起回傳的提示（Roger 2026-12-10：只要是手寫就一律提示）。
 * 顯示在辨識按鈕下方，不擋操作，存檔後消失
 */
export const BEAN_PHOTO_HANDWRITING_NOTICE = '照片含手寫文字，辨識結果可能有誤，請檢查各欄位。'
