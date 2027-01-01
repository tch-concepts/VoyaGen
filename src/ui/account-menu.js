/**
 * 右上角帳號選單與登入頁的登入狀態畫面。原本在 src/auth.js。
 */
import { GOOGLE_CLIENT_ID, getUserProfile, initTokenClient, isLoggedIn, voyaAuth } from '../services/auth.js';
import { bindActions } from './actions.js';
import { voyaSafe } from './html.js';
import { renderDashboard } from '../views/library.js';
import { registerUiHooks } from '../services/ui-hooks.js';
import { saver } from '../services/saver.js';

// 按「登出」：還有修改沒存好 (排隊中、儲存中或失敗) 才詢問；取消就不登出。沒有未存的修改直接登出
export function handleLogoutClick(ask = (msg) => confirm(msg)) {
    if (saver.hasUnsaved() && !ask('還有修改尚未儲存，確定要登出嗎？')) return false;
    voyaAuth.logout();
    return true;
}

// 處理頂欄使用者圓形圖示點擊事件
export function handleUserButtonClick() {
    const dropdown = document.getElementById('user-dropdown');
    if (dropdown) {
        dropdown.classList.toggle('hidden');
    }
}

// 更新頁面上的登入狀態與 UI
export function updateAuthUI() {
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
        const pictureUrl = loggedIn ? voyaSafe.safeHttpsUrl(profile?.picture) : '';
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
        renderDashboard();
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

// 登入、登出與使用者選單按鈕 (index.html 與各畫面字串裡的 data-action)
// BEGIN actions
bindActions(document, {
    click: {
        'user-menu-toggle': () => handleUserButtonClick(),
        'auth-login': () => voyaAuth.login(),
        'auth-logout': () => handleLogoutClick(),
    },
});
// END actions

// DOM 加載後初始化
document.addEventListener('DOMContentLoaded', () => {
    updateAuthUI();
    // 延遲等 GSI SDK 加載
    setTimeout(() => {
        initTokenClient();
    }, 500);
});

// 服務層 (services/auth.js) 要更新右上角帳號選單時，透過 ui-hooks 呼叫這裡
registerUiHooks({ updateAuthUI });
