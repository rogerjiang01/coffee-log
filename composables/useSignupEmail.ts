/** 註冊頁已經填的電子郵件，去看隱私說明再回來時用。只在記憶體裡，不放在網址裡 */
export function useSignupEmail() {
  return useState('signup-email', () => '')
}
