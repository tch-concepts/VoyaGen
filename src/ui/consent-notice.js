/**
 * 登入授權提醒：Google 授權畫面的雲端硬碟勾選框預設沒勾，沒勾就拿不到 drive.file。
 * 提醒框與「尚未授權」畫面的字句只定義在這裡 (缺權限的判斷在 data/drive-scope.js)。
 */
export const CONSENT_NOTICE_TITLE = '登入時請勾選 Google 雲端硬碟的存取權限';
export const CONSENT_NOTICE_TEXT = '未勾選時，VoyaGen 無法讀取或儲存您的行程。VoyaGen 只會存取由它建立的行程檔，無法讀取您其他的雲端硬碟檔案。';

export const SCOPE_MISSING_TITLE = '尚未授權存取 Google 雲端硬碟';
export const SCOPE_MISSING_TEXT = '請重新登入，並在 Google 授權畫面勾選雲端硬碟的存取權限。';
export const RELOGIN_LABEL = '重新登入';

// 醒目提醒 (既有的 amber 警示色)
export const CONSENT_NOTICE_HTML = `<div class="p-4 rounded-xl bg-amber-50 border border-amber-300 text-left flex items-start gap-3 max-w-md mx-auto">
    <i class="fa-solid fa-square-check text-amber-600 text-lg mt-0.5"></i>
    <div class="space-y-1 leading-relaxed">
        <p class="font-bold text-amber-900 text-sm">${CONSENT_NOTICE_TITLE}</p>
        <p class="text-xs text-amber-800">${CONSENT_NOTICE_TEXT}</p>
    </div>
</div>`;

// 「尚未授權」畫面 (登入後沒勾雲端硬碟、或讀 Drive 回 403 缺權限)
export const SCOPE_MISSING_HTML = `<div class="border-2 border-dashed border-amber-200 bg-amber-50/50 rounded-2xl p-8 text-center col-span-full">
    <div class="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-3 text-lg">
        <i class="fa-solid fa-lock"></i>
    </div>
    <h3 class="font-bold text-slate-800 text-base mb-1">${SCOPE_MISSING_TITLE}</h3>
    <p class="text-xs text-slate-500 max-w-md mx-auto mb-4">${SCOPE_MISSING_TEXT}</p>
    <button data-action="auth-login" class="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm mb-4">${RELOGIN_LABEL}</button>
    <div class="mt-2">${CONSENT_NOTICE_HTML}</div>
</div>`;

// 把頁面上標了 data-consent-notice 的空位填成提醒框
export function fillConsentNotices(root = document) {
    root.querySelectorAll('[data-consent-notice]').forEach(el => { el.innerHTML = CONSENT_NOTICE_HTML; });
}
