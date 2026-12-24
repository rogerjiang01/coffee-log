/** 登入頁已經填的電子郵件，按「忘記密碼」時帶到 /forgot-password。只在記憶體裡，不放在網址裡 */
export function useForgotPasswordEmail() {
  return useState('forgot-password-email', () => '')
}
