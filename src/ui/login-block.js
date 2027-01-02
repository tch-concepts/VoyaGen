// 未登入時的登入區塊：行程庫與關於頁共用 (標題、說明、勾選提醒框、按鈕)。字句只定義在這裡。
import { CONSENT_NOTICE_HTML } from './consent-notice.js';

export const LOGIN_TITLE = '開始使用 VoyaGen';
export const LOGIN_TEXT = '登入後，VoyaGen 會在您的雲端硬碟建立行程資料夾，並列出您的所有行程。';
export const LOGIN_BUTTON_LABEL = '登入 Google 帳號';

const G_LOGO = '<svg class="w-6 h-6 inline-block rounded-full bg-white p-1" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>';

// title 預設是新標題；行程庫在授權過期時傳入 voyaAuth.loginMsg(LOGIN_TITLE) (過期時回傳過期字句)。
// title 必須已經是跳脫過的文字。
export function loginBlockHtml(title = LOGIN_TITLE) {
    return `<h3 class="font-black text-slate-900 text-2xl mb-2">${title}</h3>
<p class="text-sm text-slate-500 max-w-md mx-auto mb-6">${LOGIN_TEXT}</p>
<div class="mb-6">${CONSENT_NOTICE_HTML}</div>
<button data-action="auth-login" class="btn-brand text-sm font-bold px-6 py-3 rounded-xl transition-all shadow-md inline-flex items-center justify-center gap-3">
    ${G_LOGO}
    <span>${LOGIN_BUTTON_LABEL}</span>
</button>`;
}

// 靜態頁面標記 data-login-block 的空位填入登入區塊
export function fillLoginBlocks(root = document) {
    root.querySelectorAll('[data-login-block]').forEach(el => { el.innerHTML = loginBlockHtml(); });
}
