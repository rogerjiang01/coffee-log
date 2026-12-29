/** 註冊頁已經填的電子郵件，按「去登入」時帶到登入頁。只在記憶體裡，不放在網址裡 */
export function useLoginEmail() {
  return useState('login-email', () => '')
}
