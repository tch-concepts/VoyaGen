/**
 * VoyaGen Google Identity Services (GSI) 登入與 Token 管理模組
 * 處理 Google OAuth 2.0 授權 (Drive.file Scope)
 */
import { VOYA_CONFIG } from '../config.js';
import { hookAuthUi, hookToast, hookViewer } from './ui-hooks.js';
import { voyaDrive } from './drive.js';
import { navigateTo } from '../router.js';
import { setTokenProvider } from './store.js';
import { confirmLeaveIfUnsaved, saver } from './saver.js';
import { hasDriveScope } from '../data/drive-scope.js';

// 預設 Client ID (優先讀取 localStorage，次之讀取 VOYA_CONFIG)
export let GOOGLE_CLIENT_ID = localStorage.getItem('voyagen_google_client_id') || VOYA_CONFIG.DEFAULT_CLIENT_ID;

const SCOPES = [
    'openid',
    'profile',
    'email',
    'https://www.googleapis.com/auth/drive.file'
].join(' ');

let tokenClient = null;
let currentTokenResponse = null;

// 登入到期後，所有需要登入的動作都顯示這一句 (只在這裡定義)
const EXPIRED_MSG = '登入已過期，請重新登入。';
let scopeMissing = false;     // 登入時沒勾雲端硬碟 (沒有 drive.file)：不進行程庫，顯示「尚未授權」；重新登入或登出時清掉
let loginExpired = false;     // 這個分頁的登入是「到期」失效的 (不是登出)；重新登入或登出時清掉
let lastKnownExpiry = 0;      // 最後一次讀到的有效權杖到期時間，用來判斷其他分頁清掉權杖是不是因為到期

// 需要登入的動作沒有登入時要顯示的話：到期失效時一律是 EXPIRED_MSG，否則用原本那句
function loginMsg(fallbackMsg) {
    return loginExpired ? EXPIRED_MSG : fallbackMsg;
}

// 同上，直接顯示成提示；畫面上已經有「登入已過期」那句時不再疊一個
function toastLoginNeeded(fallbackMsg, type = 'error', duration) {
    const msg = loginMsg(fallbackMsg);
    if (msg === EXPIRED_MSG && isToastShowing(EXPIRED_MSG)) return null;
    return hookToast(msg, type, duration);
}

function isToastShowing(msg) {
    const container = document.getElementById('toast-container');
    return !!container && Array.from(container.children).some(t => t.textContent === msg && t.style.opacity !== '0');
}

// 權杖到期：權杖與個人資料已清掉。畫面上的行程留著但改成唯讀，右上角改回未登入，並提示一次
function markExpired() {
    if (loginExpired) return;
    loginExpired = true;
    lastKnownExpiry = 0;
    currentTokenResponse = null;
    // 不在讀權杖的途中改畫面：等目前這段程式跑完
    setTimeout(() => {
        if (!loginExpired) return; // 這期間已經重新登入
        const dropdown = document.getElementById('user-dropdown');
        if (dropdown) dropdown.classList.add('hidden');
        voyaDrive.dropSignedInControls();
        hookAuthUi();
        hookViewer.dropWriteAccess();
        toastLoginNeeded(EXPIRED_MSG, 'info', 8000);
    }, 0);
}

function isLoginExpired() {
    return loginExpired;
}

// 設定並儲存 Client ID (存不進 localStorage 時丟出錯誤，原本的 ID 不變)
function setClientId(newClientId) {
    const id = newClientId.trim();
    localStorage.setItem('voyagen_google_client_id', id);
    GOOGLE_CLIENT_ID = id;
    initTokenClient();
}

// 初始化 Token Client
export function initTokenClient() {
    if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2) {
        console.warn('Google GSI SDK 尚未載入完成');
        return;
    }
    if (!GOOGLE_CLIENT_ID) {
        console.info('未設定 Google Client ID，請至設定或登入頁填寫');
        return;
    }

    try {
        tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: GOOGLE_CLIENT_ID,
            scope: SCOPES,
            callback: (response) => {
                if (response.error) {
                    console.error('Google OAuth 授權失敗:', response);
                    hookViewer.cancelPendingCopy();
                    alert(`授權失敗: ${response.error_description || response.error}`);
                    return;
                }
                
                currentTokenResponse = response;
                // 計算過期時間 (保留 60 秒 buffer)
                const expiresInMs = (parseInt(response.expires_in) - 60) * 1000;
                const expiryTime = Date.now() + expiresInMs;

                localStorage.setItem('voyagen_access_token', response.access_token);
                localStorage.setItem('voyagen_token_expiry', expiryTime.toString());
                loginExpired = false;
                scopeMissing = !hasDriveScope(response);
                if (scopeMissing) console.warn('登入回應沒有 drive.file 權限');

                console.log('✅ 成功取得 Google AccessToken');
                // 可能換了帳號：清掉上一個帳號的資料夾暫存、行程與可寫狀態。還沒存好的最新修改先取出，之後同帳號同行程才補存
                const unsavedJob = saver.detach();
                resetSessionState();
                const profileReady = fetchUserProfile(response.access_token);
                hookAuthUi();

                // 沒登入時按了「複製」，或還有沒存好的修改：留在原行程，重新載入後完成；否則照舊切換至 Dashboard
                const resumed = hookViewer.resumeCopyAfterLogin() || hookViewer.resumeSaveAfterLogin(unsavedJob, profileReady);
                if (!resumed) {
                    navigateTo('dashboard');
                }
            },
            // 登入視窗被關掉或打不開：複製意圖作廢
            error_callback: () => {
                hookViewer.cancelPendingCopy();
            },
        });
    } catch (e) {
        console.error('初始化 Google Token Client 出錯:', e);
    }
}

// 撈取 Google 使用者個人資料 (User Profile)
async function fetchUserProfile(token) {
    try {
        const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            const profile = await res.json();
            localStorage.setItem('voyagen_user_profile', JSON.stringify(pickProfileFields(profile)));
            hookAuthUi();
        }
    } catch (e) {
        console.warn('無法抓取 User Profile:', e);
    }
}

// 個人資料只保存畫面用到的三個欄位 (右上角的名字、電子郵件、頭像)，而且只收文字；
// Google 回覆裡的其他欄位 (例如帳號識別碼 sub、email_verified) 不寫進瀏覽器
const PROFILE_FIELDS = ['name', 'email', 'picture'];
function pickProfileFields(profile) {
    const picked = {};
    if (!profile || typeof profile !== 'object') return picked;
    for (const key of PROFILE_FIELDS) {
        if (typeof profile[key] === 'string') picked[key] = profile[key];
    }
    return picked;
}

export function getUserProfile() {
    const raw = localStorage.getItem('voyagen_user_profile');
    if (!raw) return null;
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return null; }
    const picked = pickProfileFields(parsed);
    // 舊版存的是整份回覆：讀到時縮成只剩需要的欄位
    const slim = JSON.stringify(picked);
    if (slim !== raw) localStorage.setItem('voyagen_user_profile', slim);
    return picked;
}

// 登入沒有開始時的提示：登入元件出錯、還沒就緒、Client ID 存不進去
const LOGIN_NOT_STARTED_MSG = '無法開始登入，請重新整理後再試。';
// 真的沒有 Client ID、需要使用者填寫時的提示
const CLIENT_ID_NEEDED_MSG = '請先填寫有效的 Google OAuth Client ID';

// 觸發登入。真的叫出 Google 登入時回傳 true；沒啟動 (取消輸入 Client ID、Client ID 存不進去、登入元件還沒就緒或出錯) 回傳 false。
// 不會丟出錯誤：呼叫端看到 false 就把複製意圖作廢
function login() {
    try {
        if (!GOOGLE_CLIENT_ID) {
            const inputId = prompt('請輸入您的 Google Cloud OAuth Client ID：\n(可在 Google Cloud Console 的 Credentials 頁面取得)');
            if (!(inputId && inputId.trim())) return false; // 使用者自己取消，不另外提示
            setClientId(inputId);
        }

        if (!tokenClient) {
            initTokenClient();
        }

        if (tokenClient) {
            tokenClient.requestAccessToken({ prompt: 'consent' });
            return true;
        }
    } catch (e) {
        // 例如 Client ID 存不進 localStorage (QuotaExceededError)、登入元件丟出錯誤
        console.error('無法開始 Google 登入:', e);
        alert(LOGIN_NOT_STARTED_MSG);
        return false;
    }
    alert(GOOGLE_CLIENT_ID ? LOGIN_NOT_STARTED_MSG : CLIENT_ID_NEEDED_MSG);
    return false;
}

// 登入狀態換了 (登入、登出、另一個分頁換帳號) 時清掉跟帳號綁在一起的一切：
// 資料夾 ID、目前的行程、可寫的檔案 ID、復原紀錄、編輯視窗
function resetSessionState() {
    voyaDrive.resetDriveSession();
    hookViewer.resetViewerState();
}

// 另一個分頁登入、登出或換了帳號：這個分頁的可寫狀態立刻失效，並請使用者重新載入
window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== 'voyagen_access_token') return;
    // 另一個分頁發現權杖到期而清掉：和這個分頁自己發現到期一樣處理 (行程留著、改唯讀)
    if (e.key === 'voyagen_access_token' && e.newValue === null && lastKnownExpiry && Date.now() > lastKnownExpiry) {
        markExpired();
        return;
    }
    // 還有修改沒存好：先問。取消就不重設，本分頁的行程與未存內容留在記憶體 (可先下載)；登入已經換了，之後的存檔會因登入不符而失敗，不會寫進別的帳號
    if (!confirmLeaveIfUnsaved()) return;
    if (e.newValue) loginExpired = false;
    scopeMissing = false;
    resetSessionState();
    hookAuthUi();
    hookToast('登入狀態在其他分頁改變了，請重新載入這個頁面。', 'info', 10000);
});

// 登出
function logout() {
    const token = getAccessToken();
    if (token && typeof google !== 'undefined' && google.accounts && google.accounts.oauth2) {
        google.accounts.oauth2.revoke(token, () => {
            console.log('已撤銷 AccessToken');
        });
    }
    localStorage.removeItem('voyagen_access_token');
    localStorage.removeItem('voyagen_token_expiry');
    localStorage.removeItem('voyagen_user_profile');
    currentTokenResponse = null;
    loginExpired = false;
    scopeMissing = false;
    lastKnownExpiry = 0;
    resetSessionState();

    const dropdown = document.getElementById('user-dropdown');
    if (dropdown) dropdown.classList.add('hidden');

    hookAuthUi();
    navigateTo('about');
}

// 取得目前的 AccessToken (自動檢查過期)
function getAccessToken() {
    const token = localStorage.getItem('voyagen_access_token');
    const expiry = localStorage.getItem('voyagen_token_expiry');

    if (!token || !expiry) return null;
    if (Date.now() > parseInt(expiry)) {
        console.warn('AccessToken 已過期，請重新登入');
        localStorage.removeItem('voyagen_access_token');
        localStorage.removeItem('voyagen_token_expiry');
        localStorage.removeItem('voyagen_user_profile');
        markExpired();
        return null;
    }
    lastKnownExpiry = parseInt(expiry);
    return token;
}

// 頁面放著不動也要發現到期 (右上角不能一直顯示已登入)：每 30 秒、以及切回這個分頁時檢查一次
setInterval(getAccessToken, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) getAccessToken(); });
window.addEventListener('focus', () => getAccessToken());

// 檢查是否已登入
export function isLoggedIn() {
    return !!getAccessToken();
}

// session.js 用存取權杖判斷「登入狀態有沒有換」
setTokenProvider(() => voyaAuth.getAccessToken());

// 對外 API (右上角選單的 updateAuthUI、handleUserButtonClick 已搬到 ui/account-menu.js)
export const voyaAuth = {
    setClientId,
    login,
    logout,
    getAccessToken,
    isLoggedIn,
    getUserProfile,
    EXPIRED_MSG,
    isLoginExpired,
    isScopeMissing: () => scopeMissing,
    loginMsg,
    toastLoginNeeded
};
