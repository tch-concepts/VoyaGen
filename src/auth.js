/**
 * VoyaGen Google Identity Services (GSI) 登入與 Token 管理模組
 * 處理 Google OAuth 2.0 授權 (Drive.file & Generative-Language Scopes)
 */

// 預設 Client ID (優先讀取 localStorage，次之讀取 VOYA_CONFIG)
let GOOGLE_CLIENT_ID = localStorage.getItem('voyagen_google_client_id') || (typeof VOYA_CONFIG !== 'undefined' ? VOYA_CONFIG.DEFAULT_CLIENT_ID : '');

const SCOPES = [
    'openid',
    'profile',
    'email',
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/generative-language.retriever'
].join(' ');

let tokenClient = null;
let currentTokenResponse = null;

// 登入到期後，所有需要登入的動作都顯示這一句 (只在這裡定義)
const EXPIRED_MSG = '登入已過期，請重新登入。';
let loginExpired = false;     // 這個分頁的登入是「到期」失效的 (不是登出)；重新登入或登出時清掉
let lastKnownExpiry = 0;      // 最後一次讀到的有效權杖到期時間，用來判斷其他分頁清掉權杖是不是因為到期

// 需要登入的動作沒有登入時要顯示的話：到期失效時一律是 EXPIRED_MSG，否則用原本那句
function loginMsg(fallbackMsg) {
    return loginExpired ? EXPIRED_MSG : fallbackMsg;
}

// 同上，直接顯示成提示；畫面上已經有「登入已過期」那句時不再疊一個
function toastLoginNeeded(fallbackMsg, type = 'error', duration) {
    const msg = loginMsg(fallbackMsg);
    if (!window.voyaDrive || typeof window.voyaDrive.showToast !== 'function') return null;
    if (msg === EXPIRED_MSG && isToastShowing(EXPIRED_MSG)) return null;
    return window.voyaDrive.showToast(msg, type, duration);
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
        if (window.voyaDrive && typeof window.voyaDrive.dropSignedInControls === 'function') window.voyaDrive.dropSignedInControls();
        updateAuthUI();
        if (window.voyaRender && typeof window.voyaRender.dropWriteAccess === 'function') window.voyaRender.dropWriteAccess();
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
function initTokenClient() {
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
                    if (window.voyaRender && typeof window.voyaRender.cancelPendingCopy === 'function') window.voyaRender.cancelPendingCopy();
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

                console.log('✅ 成功取得 Google AccessToken');
                // 可能換了帳號：清掉上一個帳號的資料夾暫存、行程與可寫狀態
                resetSessionState();
                fetchUserProfile(response.access_token);
                updateAuthUI();

                // 沒登入時按了「複製」：留在原行程，重新載入後完成複製；否則照舊切換至 Dashboard
                const resumed = window.voyaRender && typeof window.voyaRender.resumeCopyAfterLogin === 'function'
                    && window.voyaRender.resumeCopyAfterLogin();
                if (!resumed && typeof navigateTo === 'function') {
                    navigateTo('dashboard');
                }
            },
            // 登入視窗被關掉或打不開：複製意圖作廢
            error_callback: () => {
                if (window.voyaRender && typeof window.voyaRender.cancelPendingCopy === 'function') window.voyaRender.cancelPendingCopy();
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
            updateAuthUI();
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

function getUserProfile() {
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

// 點擊右上角使用者按鈕
function handleUserButtonClick() {
    if (isLoggedIn()) {
        const dropdown = document.getElementById('user-dropdown');
        if (dropdown) dropdown.classList.toggle('hidden');
    } else {
        login();
    }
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
// 資料夾 ID、目前的行程、可寫的檔案 ID、復原紀錄、編輯視窗、聊天紀錄與草稿、AI 產生表單
function resetSessionState() {
    if (window.voyaDrive && typeof window.voyaDrive.resetDriveSession === 'function') window.voyaDrive.resetDriveSession();
    if (window.voyaRender && typeof window.voyaRender.resetViewerState === 'function') window.voyaRender.resetViewerState();
    if (window.voyaGenerator && typeof window.voyaGenerator.initGeneratorView === 'function') window.voyaGenerator.initGeneratorView();
}

// 另一個分頁登入、登出或換了帳號：這個分頁的可寫狀態立刻失效，並請使用者重新載入
window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== 'voyagen_access_token') return;
    // 另一個分頁發現權杖到期而清掉：和這個分頁自己發現到期一樣處理 (行程留著、改唯讀)
    if (e.key === 'voyagen_access_token' && e.newValue === null && lastKnownExpiry && Date.now() > lastKnownExpiry) {
        markExpired();
        return;
    }
    if (e.newValue) loginExpired = false;
    resetSessionState();
    updateAuthUI();
    if (window.voyaDrive && typeof window.voyaDrive.showToast === 'function') {
        window.voyaDrive.showToast('登入狀態在其他分頁改變了，請重新載入這個頁面。', 'info', 10000);
    }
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
    lastKnownExpiry = 0;
    resetSessionState();

    const dropdown = document.getElementById('user-dropdown');
    if (dropdown) dropdown.classList.add('hidden');

    updateAuthUI();
    if (typeof navigateTo === 'function') {
        navigateTo('about');
    }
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
function isLoggedIn() {
    return !!getAccessToken();
}

// 處理頂欄使用者圓形圖示點擊事件
function handleUserButtonClick() {
    const dropdown = document.getElementById('user-dropdown');
    if (dropdown) {
        dropdown.classList.toggle('hidden');
    }
}

// 更新頁面上的登入狀態與 UI
function updateAuthUI() {
    const loggedIn = isLoggedIn();
    const profile = getUserProfile();
    const navUserIcon = document.getElementById('nav-user-icon');
    const dropdownName = document.getElementById('user-dropdown-name');
    const dropdownEmail = document.getElementById('user-dropdown-email');
    const dropdownLoginBtn = document.getElementById('dropdown-login-btn');
    const dropdownLogoutBtn = document.getElementById('dropdown-logout-btn');
    const clientIdInput = document.getElementById('client-id-input');

    if (clientIdInput) clientIdInput.value = GOOGLE_CLIENT_ID;


    if (navUserIcon) {
        // 頭像網址來自 localStorage 裡的個人資料，只接受 https://，並用 DOM 設定 src (不拼進 HTML)
        const pictureUrl = (loggedIn && typeof voyaSafe !== 'undefined') ? voyaSafe.safeHttpsUrl(profile?.picture) : '';
        if (pictureUrl) {
            const img = document.createElement('img');
            img.src = pictureUrl;
            img.className = 'w-6 h-6 rounded-full object-cover shadow-sm';
            img.referrerPolicy = 'no-referrer';
            img.alt = '';
            navUserIcon.replaceChildren(img);
        } else if (loggedIn) {
            navUserIcon.innerHTML = `<i class="fa-solid fa-user-check text-emerald-600"></i>`;
        } else {
            // 官方標準彩色 Google G Logo SVG
            navUserIcon.innerHTML = `<svg class="w-4 h-4 inline-block" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>`;
        }
    }

    if (dropdownName) dropdownName.innerText = loggedIn ? (profile?.name || 'Google 使用者') : '未登入帳號';
    if (dropdownEmail) dropdownEmail.innerText = loggedIn ? (profile?.email || '已連結 Google 帳號') : '點擊下方登入授權 Google Drive';

    if (dropdownLoginBtn && dropdownLogoutBtn) {
        if (loggedIn) {
            dropdownLoginBtn.classList.add('hidden');
            dropdownLogoutBtn.classList.remove('hidden');
            dropdownLogoutBtn.classList.add('flex');
        } else {
            dropdownLoginBtn.classList.remove('hidden');
            dropdownLoginBtn.classList.add('flex');
            dropdownLogoutBtn.classList.add('hidden');
        }
    }

    // 登入頁按鈕與面板切換
    const loginCardNotAuth = document.getElementById('login-card-not-auth');
    const loginCardAuth = document.getElementById('login-card-auth');

    if (loginCardNotAuth && loginCardAuth) {
        if (loggedIn) {
            loginCardNotAuth.classList.add('hidden');
            loginCardAuth.classList.remove('hidden');
        } else {
            loginCardNotAuth.classList.remove('hidden');
            loginCardAuth.classList.add('hidden');
        }
    }

    // 若目前在 Dashboard 畫面，同步刷新 Dashboard 列表
    const dashboardView = document.getElementById('view-dashboard');
    if (dashboardView && !dashboardView.classList.contains('hidden')) {
        if (typeof window.voyaDrive !== 'undefined' && typeof window.voyaDrive.renderDashboard === 'function') {
            window.voyaDrive.renderDashboard();
        }
    }
}

// 點擊選單外部自動關閉下拉選單
document.addEventListener('click', (e) => {
    const btn = document.getElementById('user-menu-btn');
    const dropdown = document.getElementById('user-dropdown');
    if (dropdown && btn && !btn.contains(e.target) && !dropdown.contains(e.target)) {
        dropdown.classList.add('hidden');
    }
});

// DOM 加載後初始化
document.addEventListener('DOMContentLoaded', () => {
    updateAuthUI();
    // 延遲等 GSI SDK 加載
    setTimeout(() => {
        initTokenClient();
    }, 500);
});

// 暴露全域 API
window.voyaAuth = {
    setClientId,
    login,
    logout,
    getAccessToken,
    isLoggedIn,
    getUserProfile,
    handleUserButtonClick,
    updateAuthUI,
    EXPIRED_MSG,
    isLoginExpired,
    loginMsg,
    toastLoginNeeded
};
