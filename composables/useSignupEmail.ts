/** 帶到註冊頁的電子郵件：登入頁按「註冊」時已經填的，或註冊頁自己去看隱私說明再回來時用。只在記憶體裡，不放在網址裡 */
export function useSignupEmail() {
  return useState('signup-email', () => '')
}
