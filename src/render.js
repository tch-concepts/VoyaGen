// 行程資料與全域狀態
let itineraryData = null;
let currentLoadedKey = null; // 開檔暫存的鍵：`${資料網址}|${登入權杖}`
let loadSeq = 0;             // 開檔請求的序號，只採用最後一個
let detachedActive = false;  // 畫面上是一份沒有對應檔案的行程 (例如 AI 產生但存檔失敗)
// window.currentLoadedFileId (定義在 session.js)：目前打開、Drive 在「目前這個登入狀態」下確認可編輯的檔案 ID；其他情況一律是 null
window.currentLoadedFileId = null;
// AI 聊天紀錄的初始內容 (固定的歡迎訊息)，換檔或換人時還原
const initialChatLogHtml = (document.getElementById('ai-chat-log') || {}).innerHTML || '';

// UndoStack (復原歷史紀錄佇列) - 限制最多 20 步以控管記憶體
const MAX_UNDO_STEPS = 20;
const undoStackInternal = [];

window.voyaUndoStack = {
    // baseline：畫面上這份行程「修改前」的樣子。每次修改時，先把它放進復原紀錄，再換成修改後的樣子。
    // (呼叫 push 時 data 已經是修改後的內容，所以不能把 data 本身當成復原點)
    baseline: null,
    setBaseline(data) {
        this.baseline = data ? JSON.parse(JSON.stringify(data)) : null;
    },
    push(data) {
        if (!data) return;
        if (this.baseline) undoStackInternal.push(this.baseline);
        this.baseline = JSON.parse(JSON.stringify(data));
        if (undoStackInternal.length > MAX_UNDO_STEPS) {
            undoStackInternal.shift();
        }
        this.updateButtonState();
    },
    undo() {
        // 沒確認可寫的檔案不能復原 (也就不會存檔)
        if (!window.currentLoadedFileId || typeof voyaAuth === 'undefined' || !voyaAuth.isLoggedIn()) return;
        if (undoStackInternal.length === 0) return;
        const previousState = undoStackInternal.pop();
        this.baseline = JSON.parse(JSON.stringify(previousState));
        window.renderItineraryData(previousState);
        this.updateButtonState();
        if (window.voyaDrive) voyaDrive.showToast('↺ 已成功復原上一次修改！', 'info');

        // 只寫回目前打開、已確認可編輯的那個檔案 ID
        voyaDrive.saveItineraryToDrive(
            previousState.meta?.title || 'itinerary',
            previousState,
            window.currentLoadedFileId
        ).catch(err => {
            console.warn('Undo 背景同步至 Drive 失敗:', err);
            voyaDrive.showToast(voyaSafe.endSentence(`復原未儲存：${err.message}`), 'error', 6000);
        });
    },
    updateButtonState() {
        const btn = document.getElementById('btn-undo-toolbar');
        if (btn) {
            btn.disabled = (undoStackInternal.length === 0);
        }
    },
    clear() {
        undoStackInternal.length = 0;
        this.baseline = null;
        this.updateButtonState();
    }
};

/**
 * 問 Drive 目前登入的帳號能不能編輯這個檔案。
 * 只有明確回報 canEdit === true 才算可寫；查不到、沒權限、網路錯誤一律當唯讀。
 */
async function checkDriveCanEdit(fileId, token) {
    const access = await checkDriveAccess(fileId, token);
    return access.canEdit;
}

/**
 * 問 Drive 目前登入的帳號對這個檔能做什麼：可否編輯、可否改分享設定、目前有沒有分享。
 * 查不到一律當成都不行。
 */
async function checkDriveAccess(fileId, token) {
    const none = { canEdit: false, canShare: false, shared: null };
    if (!voyaSafe.isValidDriveId(fileId) || !token) return none;
    try {
        const fields = encodeURIComponent('capabilities(canEdit,canShare),permissions(id,type,role,allowFileDiscovery)');
        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=${fields}&supportsAllDrives=true`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) {
            // 403/404 是朋友或私人檔案的正常情況，不打擾；其他狀態 (401、5xx) 提示可以重試
            if (res.status !== 403 && res.status !== 404 && window.voyaDrive) {
                console.warn(`查詢 Drive 編輯權限失敗 (HTTP ${res.status})，改為唯讀`);
                voyaDrive.showToast('無法確認編輯權限，已改為唯讀。', 'info', 5000);
            }
            return none;
        }
        const meta = await res.json();
        return voyaDrive.shareStateFromMeta(meta);
    } catch (e) {
        console.warn('查詢 Drive 編輯權限失敗，改為唯讀:', e);
        if (window.voyaDrive) voyaDrive.showToast('無法確認編輯權限，已改為唯讀。', 'info', 5000);
        return none;
    }
}

// 別人看不到這個行程時顯示的話
const NOT_SHARED_MSG = '此行程未分享，或連結已失效。';
const NOT_SHARED_LOGIN_HINT = '若為您的行程，請先登入。';
function notSharedError() {
    const err = new Error(NOT_SHARED_MSG);
    err.notShared = true;
    return err;
}

/**
 * 不帶登入憑證，用公開讀取專用的 API 金鑰直接讀 Drive 檔 (沒登入時，或登入後用自己的帳號讀不到時)。
 * 金鑰只能讀「任何人都能看」的檔，且限定本站網址、只限 Drive API。
 * 404、403 (不是限流) 表示這個檔沒有分享；限流、伺服器錯誤、網路中斷不是，讓使用者可以重試。
 */
async function readPublicFile(fileId) {
    const apiKey = (typeof VOYA_CONFIG !== 'undefined' ? VOYA_CONFIG.DRIVE_API_KEY : '') || '';
    if (!apiKey) throw notSharedError();
    const url = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url);
    if (response.status === 403 && await isRateLimited403(response)) {
        console.warn('Drive 限制請求次數 (HTTP 403)');
        throw new Error('請求過於頻繁，請稍後再試。');
    }
    if (response.status === 403 || response.status === 404) throw notSharedError();
    if (!response.ok) throw new Error(`HTTP 錯誤: ${response.status}`);
    const text = await response.text();
    if (text.trim().startsWith('<')) throw notSharedError();
    try {
        return window.voyaYaml ? window.voyaYaml.parseYamlOrJson(text) : JSON.parse(text);
    } catch (e) {
        throw notSharedError();
    }
}

// 目前打開的檔：可否改分享設定、有沒有分享 (只有可寫的檔才有)。shared：true / false / null (無法確認)
let currentShareInfo = null; // { fileId, canShare, shared }

// 分享或停止分享之後 (行程庫或工具列)，把重新讀到的狀態套到行程頁
function updateShareInfo(fileId, state) {
    if (!currentShareInfo || currentShareInfo.fileId !== fileId || !state) return;
    currentShareInfo = { fileId, canShare: !!state.canShare, shared: (state.shared === true || state.shared === false) ? state.shared : null };
    checkPermissionsAndToggleUI();
}

// 行程頁用到暫存時，分享狀態可能已經在行程庫改過：先顯示「無法確認」，再重新讀
async function refreshCurrentShareInfo() {
    const info = currentShareInfo;
    if (!info) return;
    currentShareInfo = { ...info, shared: null };
    checkPermissionsAndToggleUI();
    const fresh = await voyaDrive.refreshShareState(info.fileId);
    updateShareInfo(info.fileId, fresh);
}

// Drive 回 403 時讀錯誤原因：限流、額度類的原因不是「沒有權限」
const DRIVE_RATE_LIMIT_REASONS = ['userRateLimitExceeded', 'rateLimitExceeded', 'sharingRateLimitExceeded', 'dailyLimitExceeded', 'quotaExceeded'];
async function isRateLimited403(response) {
    try {
        const body = await response.clone().json();
        const errors = (body && body.error && Array.isArray(body.error.errors)) ? body.error.errors : [];
        return errors.some(e => e && (DRIVE_RATE_LIMIT_REASONS.includes(e.reason) || e.domain === 'usageLimits'));
    } catch (e) {
        return false; // 讀不出原因的 403 當成沒有權限
    }
}

// 取得網址參數
function getQueryParam(name) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(name);
}

// 顏色轉換輔助函式 (HEX 轉 RGBA)
function hexToRgba(hex, alpha = 1) {
    if (!hex || typeof hex !== 'string') return `rgba(71, 85, 105, ${alpha})`;
    let cleanHex = hex.replace('#', '').trim();
    if (cleanHex.length === 3) {
        cleanHex = cleanHex.split('').map(c => c + c).join('');
    }
    if (cleanHex.length !== 6) return `rgba(71, 85, 105, ${alpha})`;
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// 將 HEX 色碼加深 (調暗)
function darkenHex(hex, factor = 0.3) {
    if (!hex || typeof hex !== 'string') return '#1e293b';
    let cleanHex = hex.replace('#', '').trim();
    if (cleanHex.length === 3) {
        cleanHex = cleanHex.split('').map(c => c + c).join('');
    }
    if (cleanHex.length !== 6) return '#1e293b';
    const r = Math.max(0, Math.min(255, Math.floor(parseInt(cleanHex.substring(0, 2), 16) * factor)));
    const g = Math.max(0, Math.min(255, Math.floor(parseInt(cleanHex.substring(2, 4), 16) * factor)));
    const b = Math.max(0, Math.min(255, Math.floor(parseInt(cleanHex.substring(4, 6), 16) * factor)));
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

// 將 HEX 色碼提亮
function lightenHex(hex) {
    if (!hex || typeof hex !== 'string') return '#7dd3fc';
    let cleanHex = hex.replace('#', '').trim();
    if (cleanHex.length === 3) {
        cleanHex = cleanHex.split('').map(c => c + c).join('');
    }
    if (cleanHex.length !== 6) return '#7dd3fc';
    let r = parseInt(cleanHex.substring(0, 2), 16);
    let g = parseInt(cleanHex.substring(2, 4), 16);
    let b = parseInt(cleanHex.substring(4, 6), 16);
    r = Math.min(255, Math.floor(r + (255 - r) * 0.45));
    g = Math.min(255, Math.floor(g + (255 - g) * 0.45));
    b = Math.min(255, Math.floor(b + (255 - b) * 0.45));
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

// 主題調色盤資料庫
const DESIGNER_PALETTES = {
    rose: {
        primary_dark: '#0f172a', primary_mid: '#881337', accent_primary: '#e11d48', accent_light: '#fb7185',
        accent_bg: '#fff1f2', accent_shadow: 'rgba(225, 29, 72, 0.4)', timeline_border: '#fda4af',
        btn_gradient_from: '#881337', btn_gradient_to: '#e11d48', btn_border: '#881337', btn_shadow: 'rgba(225, 29, 72, 0.25)',
        milestone_bg_from: '#fff1f2', milestone_bg_to: '#ffe4e6', milestone_border: '#fda4af', milestone_shadow: 'rgba(225, 29, 72, 0.08)',
        flight_text: '#e11d48', map_hover: '#be123c', subtitle_text: '#fda4af', date_text: '#e11d48',
        hero_gradient_from: '#0f172a', hero_gradient_via: '#4c0519', hero_gradient_to: '#1e1b4b'
    },
    sky: {
        primary_dark: '#0f172a', primary_mid: '#1e3a8a', accent_primary: '#0284c7', accent_light: '#38bdf8',
        accent_bg: '#f0f9ff', accent_shadow: 'rgba(2, 132, 199, 0.6)', timeline_border: '#bae6fd',
        btn_gradient_from: '#1e3a8a', btn_gradient_to: '#0284c7', btn_border: '#1e3a8a', btn_shadow: 'rgba(2, 132, 199, 0.3)',
        milestone_bg_from: '#f0f9ff', milestone_bg_to: '#e0f2fe', milestone_border: '#bae6fd', milestone_shadow: 'rgba(2, 132, 199, 0.1)',
        flight_text: '#0284c7', map_hover: '#0369a1', subtitle_text: '#7dd3fc', date_text: '#0284c7',
        hero_gradient_from: '#0f172a', hero_gradient_via: '#1e3a8a', hero_gradient_to: '#0c4a6e'
    },
    emerald: {
        primary_dark: '#0f172a', primary_mid: '#064e3b', accent_primary: '#10b981', accent_light: '#6ee7b7',
        accent_bg: '#f0fdf4', accent_shadow: 'rgba(16, 185, 129, 0.4)', timeline_border: '#a7f3d0',
        btn_gradient_from: '#064e3b', btn_gradient_to: '#10b981', btn_border: '#064e3b', btn_shadow: 'rgba(16, 185, 129, 0.25)',
        milestone_bg_from: '#f0fdf4', milestone_bg_to: '#dcfce7', milestone_border: '#a7f3d0', milestone_shadow: 'rgba(16, 185, 129, 0.08)',
        flight_text: '#059669', map_hover: '#047857', subtitle_text: '#6ee7b7', date_text: '#059669',
        hero_gradient_from: '#0f172a', hero_gradient_via: '#064e3b', hero_gradient_to: '#0f172a'
    },
    amber: {
        primary_dark: '#1e1b4b', primary_mid: '#451a03', accent_primary: '#f59e0b', accent_light: '#fcd34d',
        accent_bg: '#fffbeb', accent_shadow: 'rgba(245, 158, 11, 0.4)', timeline_border: '#fde68a',
        btn_gradient_from: '#451a03', btn_gradient_to: '#f59e0b', btn_border: '#451a03', btn_shadow: 'rgba(245, 158, 11, 0.25)',
        milestone_bg_from: '#fffbeb', milestone_bg_to: '#fef3c7', milestone_border: '#fde68a', milestone_shadow: 'rgba(245, 158, 11, 0.08)',
        flight_text: '#d97706', map_hover: '#b45309', subtitle_text: '#fde047', date_text: '#d97706',
        hero_gradient_from: '#1e1b4b', hero_gradient_via: '#451a03', hero_gradient_to: '#0f172a'
    },
    indigo: {
        primary_dark: '#0f172a', primary_mid: '#311042', accent_primary: '#6366f1', accent_light: '#a5b4fc',
        accent_bg: '#eef2ff', accent_shadow: 'rgba(99, 102, 241, 0.4)', timeline_border: '#c7d2fe',
        btn_gradient_from: '#311042', btn_gradient_to: '#6366f1', btn_border: '#311042', btn_shadow: 'rgba(99, 102, 241, 0.25)',
        milestone_bg_from: '#eef2ff', milestone_bg_to: '#e0e7ff', milestone_border: '#c7d2fe', milestone_shadow: 'rgba(99, 102, 241, 0.08)',
        flight_text: '#4f46e5', map_hover: '#4338ca', subtitle_text: '#a5b4fc', date_text: '#4f46e5',
        hero_gradient_from: '#0f172a', hero_gradient_via: '#311042', hero_gradient_to: '#1e1b4b'
    }
};

function applyTheme(rawTheme) {
    const root = document.documentElement;
    if (typeof rawTheme === 'string') {
        rawTheme = { primary: rawTheme };
    }
    if (!rawTheme || typeof rawTheme !== 'object' || Array.isArray(rawTheme)) rawTheme = {};

    // 顏色值來自行程檔：無效的顏色當成沒填，下面每個變數都會明確落到預設色，
    // 所以不會留著上一個行程的顏色
    const theme = {};
    for (const [key, val] of Object.entries(rawTheme)) {
        if (key === 'primary') continue;
        const color = voyaSafe.safeCssColor(val);
        if (color) theme[key] = color;
    }
    theme.primary = (typeof rawTheme.primary === 'string') ? rawTheme.primary : '';

    const themeName = theme.primary.toLowerCase();
    const basePalette = DESIGNER_PALETTES[themeName] || null;

    const accentPrimary = voyaSafe.safeCssColor(theme.accent_primary) || (basePalette ? basePalette.accent_primary : '#0284c7');

    const computedHeroVia = (basePalette && basePalette.hero_gradient_via) ? basePalette.hero_gradient_via : darkenHex(accentPrimary, 0.35);
    const computedSubtitle = (basePalette && basePalette.subtitle_text) ? basePalette.subtitle_text : lightenHex(accentPrimary);
    const computedAccentLight = (basePalette && basePalette.accent_light) ? basePalette.accent_light : hexToRgba(accentPrimary, 0.35);
    const computedAccentBg = (basePalette && basePalette.accent_bg) ? basePalette.accent_bg : hexToRgba(accentPrimary, 0.08);
    const computedAccentShadow = (basePalette && basePalette.accent_shadow) ? basePalette.accent_shadow : hexToRgba(accentPrimary, 0.4);
    const computedTimelineBorder = (basePalette && basePalette.timeline_border) ? basePalette.timeline_border : hexToRgba(accentPrimary, 0.35);
    const computedDateText = (basePalette && basePalette.date_text) ? basePalette.date_text : accentPrimary;

    const computedTheme = {
        '--color-primary-dark': theme.primary_dark || (basePalette ? basePalette.primary_dark : '#0f172a'),
        '--color-primary-mid': theme.primary_mid || (basePalette ? basePalette.primary_mid : accentPrimary),
        '--color-accent-primary': accentPrimary,
        '--color-accent-light': theme.accent_light || computedAccentLight,
        '--color-accent-bg': theme.accent_bg || computedAccentBg,
        '--color-accent-shadow': theme.accent_shadow || computedAccentShadow,
        '--color-timeline-border': theme.timeline_border || computedTimelineBorder,
        '--color-btn-gradient-from': theme.btn_gradient_from || (basePalette ? basePalette.btn_gradient_from : accentPrimary),
        '--color-btn-gradient-to': theme.btn_gradient_to || (basePalette ? basePalette.btn_gradient_to : accentPrimary),
        '--color-btn-border': theme.btn_border || (basePalette ? basePalette.btn_border : accentPrimary),
        '--color-btn-shadow': theme.btn_shadow || (basePalette ? basePalette.btn_shadow : hexToRgba(accentPrimary, 0.25)),
        '--color-milestone-bg-from': theme.milestone_bg_from || (basePalette ? basePalette.milestone_bg_from : computedAccentBg),
        '--color-milestone-bg-to': theme.milestone_bg_to || (basePalette ? basePalette.milestone_bg_to : hexToRgba(accentPrimary, 0.15)),
        '--color-milestone-border': theme.milestone_border || (basePalette ? basePalette.milestone_border : computedTimelineBorder),
        '--color-milestone-shadow': theme.milestone_shadow || (basePalette ? basePalette.milestone_shadow : hexToRgba(accentPrimary, 0.08)),
        '--color-flight-text': theme.flight_text || (basePalette ? basePalette.flight_text : accentPrimary),
        '--color-map-hover': theme.map_hover || (basePalette ? basePalette.map_hover : accentPrimary),
        '--color-subtitle-text': theme.subtitle_text || computedSubtitle,
        '--color-date-text': theme.date_text || computedDateText,
        '--color-hero-gradient-from': theme.hero_gradient_from || (basePalette ? basePalette.hero_gradient_from : '#0f172a'),
        '--color-hero-gradient-via': theme.hero_gradient_via || computedHeroVia,
        '--color-hero-gradient-to': theme.hero_gradient_to || (basePalette ? basePalette.hero_gradient_to : '#1e1b4b'),
        '--color-logo-gradient-from': theme.btn_gradient_from || (basePalette ? basePalette.btn_gradient_from : '#4f46e5'),
        '--color-logo-gradient-to': accentPrimary || (basePalette ? basePalette.accent_primary : '#6366f1')
    };

    // 每個變數都設定；萬一算出來的值無效，改設預設的中性色
    for (const [cssVar, val] of Object.entries(computedTheme)) {
        root.style.setProperty(cssVar, voyaSafe.safeCssColor(val) || '#475569');
    }

    const faviconColor = accentPrimary;
    const faviconEl = document.getElementById("favicon");
    if (faviconEl) {
        const svgContent = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='14' fill='${encodeURIComponent(faviconColor)}'/><path d='M16 2 A14 14 0 0 0 2 16 A14 14 0 0 0 16 30 A14 14 0 0 0 30 16 A14 14 0 0 0 16 2 Z' fill='none' stroke='white' stroke-width='1.5' opacity='0.3'/><path d='M16 2 Q22 16 16 30 Q10 16 16 2' fill='none' stroke='white' stroke-width='1.5' opacity='0.4'/><path d='M2 16 H30' fill='none' stroke='white' stroke-width='1.5' opacity='0.4'/><path d='M12 18 L24 8 L20 22 L16 19 L12 18 Z M16 19 L24 8 L12 18 Z' fill='white'/></svg>`;
        faviconEl.href = `data:image/svg+xml,${svgContent}`;
    }
}

// 切換天數
function switchDay(dayNum) {
    // dayNum 會進 id 和事件程式，只收正整數
    dayNum = voyaSafe.toPositiveInt(dayNum);
    if (dayNum === null) return;
    localStorage.setItem('selectedDay', dayNum);

    document.querySelectorAll('.day-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.classList.add('text-slate-600', 'border-slate-100', 'hover:bg-slate-50');
    });

    const activeBtn = document.getElementById('btn-day' + dayNum);
    if (activeBtn) {
        activeBtn.classList.remove('text-slate-600', 'border-slate-100', 'hover:bg-slate-50');
        activeBtn.classList.add('active');
    }

    const dayContentArea = document.getElementById('day-content-area');
    if (!dayContentArea || !itineraryData) return;

    const days = itineraryData.days || [];
    const dayData = days.find(d => d.day_number === dayNum);
    if (!dayData) {
        dayContentArea.innerHTML = `<div class="p-8 bg-rose-50 text-rose-600 rounded-xl font-bold text-center">找不到 Day ${dayNum} 行程內容</div>`;
        return;
    }

    const timeline = dayData.timeline || dayData.items || dayData.activities || [];
    let timelineHtml = timeline.map((item, index) => {
        if (item.type === "split") {
            return renderSplitHtml(item);
        } else {
            return renderItemHtml(item, '', dayNum, index);
        }
    }).join("");

    if (window.voyaEditor && typeof window.voyaEditor.isEditMode === 'function' && window.voyaEditor.isEditMode()) {
        timelineHtml += `
            <div class="mt-8 pt-4 border-t border-dashed border-slate-200 text-center">
                <button onclick="voyaEditor.addItem(${dayNum})" class="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-2 mx-auto cursor-pointer">
                    <i class="fa-solid fa-plus text-xs"></i>
                    新增 Day ${dayNum} 行程景點
                </button>
            </div>
        `;
    }

    const dayHeaderHtml = `
        <div class="mb-6 border-b pb-4 border-slate-100 flex items-center justify-between">
            <div>
                <div class="text-amber-600 font-bold text-base tracking-widest font-mono uppercase mb-1.5">${voyaSafe.escapeHtml(dayData.date_label || `Day ${dayNum}`)}</div>
                <h2 class="text-2xl font-black text-indigo-900 tracking-tight">${voyaSafe.escapeHtml(dayData.day_title)}</h2>
            </div>
        </div>
    `;

    dayContentArea.innerHTML = `<div class="animate-fade-in">${dayHeaderHtml} ${timelineHtml}</div>`;

    const toggleEl = document.getElementById('transfer-toggle');
    if (toggleEl && localStorage.getItem('showTransfers') !== null) {
        toggleEl.checked = localStorage.getItem('showTransfers') === 'true';
    }

    toggleTransfers();
}
window.switchDay = switchDay;

// 切換交通隱藏與顯示
function toggleTransfers() {
    const toggleElement = document.getElementById('transfer-toggle');
    if (!toggleElement) return;

    const isChecked = toggleElement.checked;
    localStorage.setItem('showTransfers', isChecked);

    document.querySelectorAll('.timeline-item-transfer').forEach(el => {
        el.classList.toggle('hidden', !isChecked);
    });
}
window.toggleTransfers = toggleTransfers;

/**
 * 關掉所有寫入：可寫的檔案 ID、編輯模式、復原紀錄、AI 抽屜。
 * 換檔、換帳號、讀檔失敗、登出時呼叫。
 */
function resetWriteState() {
    window.currentLoadedFileId = null;
    currentShareInfo = null;
    // 之前開始的動作 (編輯視窗、AI 聊天、開檔) 都因此作廢
    voyaSession.bumpView();
    if (window.voyaUndoStack) window.voyaUndoStack.clear();
    if (window.voyaEditor && typeof window.voyaEditor.closeItemEditModal === 'function') window.voyaEditor.closeItemEditModal();
    const chatLog = document.getElementById('ai-chat-log');
    if (chatLog) chatLog.innerHTML = initialChatLogHtml;
    const chatInput = document.getElementById('ai-chat-input');
    if (chatInput) chatInput.value = '';
    if (window.voyaEditor && typeof window.voyaEditor.isEditMode === 'function' && window.voyaEditor.isEditMode()) {
        window.voyaEditor.toggleEditMode(false, false);
    }
    if (typeof window.toggleAiDrawer === 'function') window.toggleAiDrawer(false);
}

/**
 * 清掉目前顯示的行程：資料、開檔暫存、標題、側欄、可寫狀態。之後畫面上沒有可以複製、下載、列印或編輯的行程。
 */
function clearLoadedItinerary() {
    itineraryData = null;
    currentLoadedKey = null;
    detachedActive = false;
    resetWriteState();

    document.title = 'VoyaGen';
    ['trip-title', 'trip-subtitle', 'trip-date', 'trip-update'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    });
    const routeEl = document.getElementById('trip-route');
    if (routeEl) { routeEl.textContent = ''; routeEl.classList.add('hidden'); }
    const dividerEl = document.getElementById('trip-divider');
    if (dividerEl) dividerEl.classList.add('hidden');
    const sidebar = document.getElementById('day-sidebar');
    if (sidebar) sidebar.innerHTML = '';

    checkPermissionsAndToggleUI();
}

/**
 * 登出、登入 (可能換帳號) 時呼叫：作廢進行中的開檔請求，清掉上一個行程與可寫狀態。
 */
function resetViewerState() {
    loadSeq++;
    clearLoadedItinerary();
    const dayContentArea = document.getElementById('day-content-area');
    if (dayContentArea) dayContentArea.innerHTML = '';
}

/**
 * 登入到期時由 auth.js 呼叫：畫面上的行程留著，只關掉寫入入口 (編輯模式、AI、復原、分享)。
 * 可寫的檔案 ID 綁在舊權杖上 (session.js)，權杖清掉後本來就讀不到；編輯視窗不關，按儲存會提示登入已過期。
 */
function dropWriteAccess() {
    currentShareInfo = null;
    if (window.voyaEditor && typeof window.voyaEditor.isEditMode === 'function' && window.voyaEditor.isEditMode()) {
        window.voyaEditor.toggleEditMode(false, true);
    }
    checkPermissionsAndToggleUI();
}

/**
 * 顯示一份還沒對應到「已確認可寫的檔案」的行程 (例如 AI 剛產生的)：唯讀，不會寫回原本打開的檔案。
 */
function showDetachedItinerary(data) {
    loadSeq++;
    resetWriteState();
    currentLoadedKey = null;
    detachedActive = true;
    window.renderItineraryData(data);
    detachedActive = !!itineraryData;
    checkPermissionsAndToggleUI();
    // 網址不再指向任何檔案，畫面和網址才對得上
    window.history.replaceState(null, '', `${window.location.pathname}#viewer`);
}

/**
 * 存檔成功後打開那個新檔：網址的 ?data= 指向新檔，然後從 Drive 讀回內容並重新確認可否編輯。
 */
function openSavedItinerary(directUrl) {
    loadSeq++;
    detachedActive = false;
    window.history.pushState(null, '', `${window.location.pathname}?data=${encodeURIComponent(directUrl)}#viewer`);
    if (typeof window.navigateTo === 'function') {
        window.navigateTo('viewer');
    } else {
        init(true);
    }
}

/**
 * 檢查與控制 Viewer 工具列權限按鈕 (AI 修改 / Undo / 複製至雲端硬碟)
 */
function checkPermissionsAndToggleUI() {
    const isLogged = typeof voyaAuth !== 'undefined' && voyaAuth.isLoggedIn();
    const dataParam = getQueryParam('data') || '';

    const btnEdit = document.getElementById('btn-toggle-edit-mode');
    const btnAi = document.getElementById('btn-ai-copilot-toggle');
    const sideHandle = document.getElementById('ai-drawer-side-handle');
    const btnUndo = document.getElementById('btn-undo-toolbar');
    const btnCopy = document.getElementById('btn-copy-to-drive-toolbar');
    const btnCopyText = document.getElementById('btn-copy-text');

    // 判斷是否為預設範本或開啟外部分享連結
    const isTemplate = !dataParam || dataParam.includes('templates/itinerary');

    // 沒有載入成功的行程時，下載、PDF、分享、複製都藏起來
    const hasData = !!itineraryData;
    ['btn-download-yaml-toolbar', 'btn-export-pdf-toolbar'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', !hasData);
    });
    // 沒有對應檔案的行程 (AI 產生但存檔失敗) 沒有可以分享的網址
    // 分享按鈕：只有能改這個檔分享設定的人看得到 (沒有對應檔案、唯讀打開別人的行程時都藏起來)
    const shareBtn = document.getElementById('btn-share-toolbar');
    const share = (hasData && !detachedActive && currentShareInfo && currentShareInfo.fileId === window.currentLoadedFileId) ? currentShareInfo : null;
    if (shareBtn) {
        shareBtn.classList.toggle('hidden', !share || !share.canShare);
        if (share && share.canShare) {
            shareBtn.setAttribute('data-tooltip', share.shared === true ? '已分享：點擊管理'
                : (share.shared === false ? '私人：點擊分享' : '無法確認：點擊重試'));
            shareBtn.setAttribute('data-share-state', share.shared === true ? 'shared' : (share.shared === false ? 'private' : 'unknown'));
            const icon = shareBtn.querySelector('i');
            if (icon) icon.className = `fa-solid ${share.shared === true ? 'fa-link' : (share.shared === false ? 'fa-share-nodes' : 'fa-circle-question')}`;
        }
    }

    if (!hasData) {
        [btnEdit, btnAi, sideHandle, btnUndo, btnCopy].forEach(el => { if (el) el.classList.add('hidden'); });
        return;
    }

    if (window.currentLoadedFileId && isLogged) {
        // 使用者有登入且載入了自己的 Drive 檔案 -> 顯示 編輯、AI 與 Undo，隱藏複製
        if (btnEdit) btnEdit.classList.remove('hidden');
        if (btnAi) btnAi.classList.remove('hidden');
        if (sideHandle) sideHandle.classList.remove('hidden');
        if (btnUndo) btnUndo.classList.remove('hidden');
        if (btnCopy) btnCopy.classList.add('hidden');
    } else {
        // 外部公開連結、預設範本或未登入 -> 隱藏 編輯、AI 與 Undo，顯示副本複製引導
        // 唯讀：若上一個檔案留著編輯模式，一併關掉 (不重畫，呼叫端接著會重畫)
        if (window.voyaEditor && typeof window.voyaEditor.isEditMode === 'function' && window.voyaEditor.isEditMode()) {
            window.voyaEditor.toggleEditMode(false, false);
        }
        if (typeof window.toggleAiDrawer === 'function') window.toggleAiDrawer(false);
        if (btnEdit) btnEdit.classList.add('hidden');
        if (btnAi) btnAi.classList.add('hidden');
        if (sideHandle) sideHandle.classList.add('hidden');
        if (btnUndo) btnUndo.classList.add('hidden');

        if (btnCopy) {
            btnCopy.classList.remove('hidden');
            if (isLogged) {
                if (btnCopyText) btnCopyText.innerText = '複製到我的雲端硬碟';
            } else {
                if (btnCopyText) btnCopyText.innerText = '登入以複製到我的雲端硬碟';
            }
        }
    }
}

/**
 * 將當前檢視的行程複製一份至使用者的 Google Drive
 */
// 沒登入時按「複製」：記下「登入後要複製這個行程」。只放在這一頁的記憶體，用一次就丟
let pendingCopyIntent = null; // { dataParam, at }
const COPY_INTENT_TTL_MS = 5 * 60 * 1000;

function cancelPendingCopy() {
    pendingCopyIntent = null;
}

// 登入完成前離開這個行程 (換頁或換行程)：意圖作廢
window.addEventListener('hashchange', () => {
    if (pendingCopyIntent && (!isOnViewer() || getQueryParam('data') !== pendingCopyIntent.dataParam)) cancelPendingCopy();
});
// 整頁離開 (之後可能按「上一頁」從瀏覽器快取還原這一頁)：意圖作廢
window.addEventListener('pagehide', cancelPendingCopy);

// 一次複製 (含登入後的重新載入) 還沒結束前，同一個登入狀態再按不會開始第二次。
// 記下是哪個登入狀態在複製：換了帳號後，舊帳號那次不擋新帳號 (舊的那次存檔前會核對登入狀態，不會寫進新帳號)
let copyInFlight = null; // { login }

function copyBusyForCurrentLogin() {
    return !!copyInFlight && copyInFlight.login === voyaSession.currentLogin();
}

async function runCopy(task) {
    const run = { login: voyaSession.currentLogin() };
    copyInFlight = run;
    try {
        await task(run);
    } finally {
        if (copyInFlight === run) copyInFlight = null;
    }
}

function isOnViewer() {
    return window.location.hash.replace('#', '').split('?')[0] === 'viewer';
}

/**
 * 登入成功後由 auth.js 呼叫。有還有效的複製意圖 (同一個行程、還在行程頁、沒過期) 就回傳 true，
 * 然後用新的登入狀態重新載入這個行程，再用重新載入到的內容複製。沒有就回傳 false (照舊跳到行程庫)。
 */
function resumeCopyAfterLogin() {
    const intent = pendingCopyIntent;
    pendingCopyIntent = null; // 只能用一次
    if (!intent) return false;
    if (Date.now() - intent.at > COPY_INTENT_TTL_MS) return false;
    if (!isOnViewer() || getQueryParam('data') !== intent.dataParam) return false;

    // 同一個登入狀態已經在複製 (正常不會發生：登入一定換了權杖)：交給那一次，回到行程庫
    if (copyBusyForCurrentLogin()) return false;
    runCopy(async (run) => {
        const ctx = voyaSession.capture();
        await init(true); // 走現有的路：Drive 讀不到就改用不登入的方式讀，唯讀
        // 重新載入期間換了行程、離開行程頁或換了登入狀態：不複製
        if (!voyaSession.isSameLogin(ctx) || !isOnViewer() || getQueryParam('data') !== intent.dataParam) return;
        if (!itineraryData) return; // 讀不到 (例如已停止分享)：init 已經顯示「此行程未分享」
        await copyItineraryNow(run);
    });
    return true;
}

async function copyCurrentItineraryToMyDrive() {
    const isLogged = typeof voyaAuth !== 'undefined' && voyaAuth.isLoggedIn();

    if (!isLogged) {
        const dataParam = getQueryParam('data');
        pendingCopyIntent = (itineraryData && dataParam) ? { dataParam, at: Date.now() } : null;
        voyaAuth.toastLoginNeeded('請先登入以複製至雲端硬碟。', 'info');
        // 登入沒有真的開始 (登入元件還沒就緒、沒有 Client ID、Client ID 存不進去、取消輸入)：複製要求當場作廢
        let started = false;
        try { started = voyaAuth.login() === true; } catch (e) { started = false; }
        if (!started) cancelPendingCopy();
        return;
    }

    if (copyBusyForCurrentLogin()) return; // 這個帳號上一次複製還沒結束
    await runCopy((run) => copyItineraryNow(run));
}

// run：這次複製的鎖。換帳號後新帳號開始了另一次複製，舊的這次結束時不再顯示訊息
async function copyItineraryNow(run) {
    if (!itineraryData) return;

    const ctx = voyaSession.capture();
    let progressToast = null;
    try {
        const title = itineraryData.meta?.title || '旅遊行程';
        progressToast = voyaDrive.showToast(`正在複製「${title}」…`, 'info', 0);

        const result = await voyaDrive.saveItineraryToDrive(`[副本] ${title}`, itineraryData);
        if (progressToast) progressToast.remove();
        if (!voyaSession.isSameLogin(ctx)) {
            if (run && copyInFlight && copyInFlight !== run) return; // 新帳號已經在複製自己的那一份
            voyaAuth.toastLoginNeeded('登入狀態已變更，請重新載入頁面。', 'info', 6000);
            return;
        }
        voyaDrive.showToast('已複製至您的雲端硬碟。', 'success');

        // 打開新建立的副本檔案
        openSavedItinerary(result.directUrl);
    } catch (err) {
        if (progressToast) progressToast.remove();
        console.error('複製行程失敗:', err);
        if (!voyaSession.isSameLogin(ctx) && run && copyInFlight && copyInFlight !== run) return; // 舊帳號那次：不打擾新帳號
        voyaDrive.showToast(voyaSafe.endSentence(`複製失敗：${err.message}`), 'error');
    }
}

/**
 * 下載當前行程為 YAML 格式檔案
 */
function downloadCurrentYaml() {
    if (!itineraryData) return;

    const yamlStr = window.voyaYaml ? window.voyaYaml.dumpYaml(itineraryData) : JSON.stringify(itineraryData, null, 2);
    const blob = new Blob([yamlStr], { type: 'text/yaml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const title = itineraryData.meta?.title || 'itinerary';
    const safeTitle = title.replace(/[/\\?%*:|"<>]/g, '_');
    a.download = `${safeTitle}.yaml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    voyaDrive.showToast('🎉 YAML 行程檔案下載成功！', 'success');
}

// 從 URL 載入資料並初始化網頁 (支援 JSON 與 YAML 自動相容)
async function init(forceReload = false) {
    const rawDataUrl = getQueryParam('data') || 'templates/itinerary.yaml';
    const dataUrl = (typeof normalizeDataUrl === 'function') ? normalizeDataUrl(rawDataUrl) : rawDataUrl;
    const dayContentArea = document.getElementById('day-content-area');

    // 開檔暫存的鍵包含登入權杖：換帳號 (或登入、登出) 後同一個連結會重新讀檔並重新查可否編輯
    const tokenNow = (typeof voyaAuth !== 'undefined') ? voyaAuth.getAccessToken() : null;
    const loadKey = `${dataUrl}|${tokenNow || ''}`;

    // 畫面上是沒有對應檔案的行程 (AI 產生但未存檔)，而且網址沒有指向其他檔案：保留它
    if (!forceReload && detachedActive && itineraryData && !getQueryParam('data')) {
        loadSeq++; // 讓更早送出的開檔請求作廢
        checkPermissionsAndToggleUI();
        return;
    }

    if (!forceReload && currentLoadedKey === loadKey && itineraryData) {
        loadSeq++; // 用到暫存也要讓更早送出的開檔請求作廢
        checkPermissionsAndToggleUI();
        refreshCurrentShareInfo(); // 分享狀態不用之前記住的
        return;
    }

    // 同時有多個開檔請求時，只採用最後一個的結果
    const mySeq = ++loadSeq;

    // 換檔或換帳號：先清掉上一個行程 (資料、標題、可寫狀態、復原、編輯視窗、聊天)，
    // 載入期間畫面上沒有舊內容可以複製、下載或編輯
    if (currentLoadedKey !== loadKey || detachedActive) {
        clearLoadedItinerary();
        if (dayContentArea) dayContentArea.innerHTML = '<div class="p-8 text-center text-slate-400 text-sm">讀取行程中...</div>';
    }

    // 記下這次開檔時的登入狀態與畫面；結果回來時不一樣就整個丟掉
    const ctx = voyaSession.capture();
    const isStale = () => mySeq !== loadSeq || !voyaSession.isCurrent(ctx);

    try {
        let headers = {};
        let finalUrl = dataUrl;

        // 只有網站名稱真的是 Google 雲端硬碟的網址才當成 Drive 檔 (判斷在 url-parser.js，和 normalizeDataUrl 共用)；
        // 其他網址照原樣由瀏覽器直接取檔，不經中繼、不帶 Google 授權
        const fileId = (window.voyaUrl && typeof window.voyaUrl.driveFileIdFromUrl === 'function')
            ? window.voyaUrl.driveFileIdFromUrl(dataUrl) : null;
        if (fileId && !voyaSafe.isValidDriveId(fileId)) {
            throw new Error('網址裡的 Google Drive 檔案 ID 格式不正確。');
        }

        // 沒確認可以寫的檔案一律唯讀：先清掉，只有 Drive 回報可編輯時才會在下面設回來
        window.currentLoadedFileId = null;

        const token = tokenNow;
        let parsed;
        let viaPublic = false;

        if (fileId && token) {
            // 登入：先用自己的憑證走 Drive API。只有 403、404 (例如讀不到別人建立的檔) 才改走沒登入的路
            const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (isStale()) return;
            if (response.status === 403 && await isRateLimited403(response)) {
                // 限流或額度：留在 Drive 這條路，請使用者稍後重試，不改用公開讀取金鑰
                console.warn('Drive 限制請求次數 (HTTP 403)');
                throw new Error('請求過於頻繁，請稍後再試。');
            }
            if (isStale()) return;
            if (response.status === 403 || response.status === 404) {
                viaPublic = true;
                parsed = await readPublicFile(fileId); // 不帶登入憑證
                if (isStale()) return;
            } else if (!response.ok) {
                // 401、限流、伺服器錯誤：不改用公開讀取金鑰，顯示可以重試的訊息
                throw new Error(`HTTP 錯誤: ${response.status}`);
            } else {
                const rawText = await response.text();
                if (isStale()) return;
                parsed = window.voyaYaml ? window.voyaYaml.parseYamlOrJson(rawText) : JSON.parse(rawText);
            }
        } else if (fileId) {
            // 沒登入：用公開讀取金鑰
            viaPublic = true;
            parsed = await readPublicFile(fileId);
            if (isStale()) return;
        } else {
            const response = await fetch(finalUrl, { headers });
            if (isStale()) return;
            if (!response.ok) throw new Error(`HTTP 錯誤: ${response.status}`);
            const rawText = await response.text();
            if (isStale()) return;
            // 使用 voyaYaml 解析 (無縫相容 JSON 與 YAML)
            parsed = window.voyaYaml ? window.voyaYaml.parseYamlOrJson(rawText) : JSON.parse(rawText);
        }

        // 相容性拆包
        if (parsed && !parsed.days && parsed.itinerary?.days) {
            parsed = parsed.itinerary;
        } else if (parsed && !parsed.days && parsed.data?.days) {
            parsed = parsed.data;
        }

        // 開檔前先檢查結構，不合格就拒絕 (通過才會取代目前顯示的行程)
        const invalidMsg = voyaSafe.validateItineraryData(parsed);
        if (invalidMsg) throw new Error(invalidMsg);

        // 只有 Drive 明確回報可以編輯，才開啟編輯、AI、復原與存檔
        // 用公開讀取金鑰讀到的是別人分享的檔：唯讀，不給可寫的 ID
        let writableId = null;
        let shareInfo = null;
        if (fileId && token && !viaPublic) {
            const access = await checkDriveAccess(fileId, token);
            if (isStale()) return;
            writableId = access.canEdit ? fileId : null;
            if (writableId && access.canShare) shareInfo = { fileId, canShare: true, shared: (access.shared === true || access.shared === false) ? access.shared : null };
        }

        // 到這裡才把「帳號 + 檔案 + 資料」一起換成這一次的結果
        itineraryData = parsed;
        window.voyaUndoStack.clear();          // 新開的行程有自己的復原紀錄
        window.voyaUndoStack.setBaseline(parsed);
        currentLoadedKey = loadKey;
        detachedActive = false;
        voyaSession.bumpView();
        voyaSession.setWritable(writableId, ctx.login);
        currentShareInfo = shareInfo;

        // 1. 初始化 Meta 與主題
        document.title = itineraryData.meta.title || "VoyaGen 旅遊行程";
        const titleEl = document.getElementById('trip-title');
        if (titleEl) {
            const titleText = itineraryData.meta.title || "";
            const titleParts = titleText.split(' ');
            if (titleParts.length >= 2) {
                const mainTitle = titleParts.slice(0, -1).join(' ');
                const highlightTitle = titleParts[titleParts.length - 1];
                titleEl.innerHTML = `
                    ${voyaSafe.escapeHtml(mainTitle)} <br class="md:hidden">
                    <span class="text-transparent bg-clip-text" style="background-image: linear-gradient(to right, var(--color-accent-light), var(--color-accent-primary)) !important;">${voyaSafe.escapeHtml(highlightTitle)}</span>
                `;
            } else {
                titleEl.innerText = titleText;
            }
        }
        document.getElementById('trip-subtitle').innerText = `✦ ${itineraryData.meta.subtitle || '旅遊行程'} ✦`;
        document.getElementById('trip-date').innerText = itineraryData.meta.date_range || '';

        const routeEl = document.getElementById('trip-route');
        const dividerEl = document.getElementById('trip-divider');
        if (routeEl) {
            routeEl.innerText = itineraryData.meta.route || "";
            if (itineraryData.meta.route) {
                routeEl.classList.remove('hidden');
                if (dividerEl) dividerEl.classList.remove('hidden');
            } else {
                routeEl.classList.add('hidden');
                if (dividerEl) dividerEl.classList.add('hidden');
            }
        }

        document.getElementById('trip-update').innerText = `最後更新：${itineraryData.meta.last_updated || '無'}`;

        applyTheme(itineraryData.meta.theme || {});

        // 2. 初始化側邊欄
        const sidebar = document.getElementById('day-sidebar');
        if (sidebar) {
            const daysList = itineraryData.days || [];
            // day_number 開檔時已確認是正整數；day_title 是純文字
            sidebar.innerHTML = daysList.map(day => `
                <button onclick="switchDay(${voyaSafe.toPositiveInt(day.day_number)})" id="btn-day${voyaSafe.toPositiveInt(day.day_number)}" class="day-btn flex-shrink-0 text-left px-4 py-3 rounded-xl border border-slate-100 font-medium text-slate-600 hover:bg-slate-50 transition-all">
                    Day ${voyaSafe.toPositiveInt(day.day_number)}
                    <span class="block text-xs font-normal opacity-80 mt-0.5">${voyaSafe.escapeHtml(day.day_title)}</span>
                </button>
            `).join("");
        }

        // 3. 綁定開關事件與工具欄
        const toggleEl = document.getElementById('transfer-toggle');
        if (toggleEl) {
            toggleEl.addEventListener('change', toggleTransfers);
        }

        const btnPdfToolbar = document.getElementById('btn-export-pdf-toolbar');
        if (btnPdfToolbar) {
            btnPdfToolbar.onclick = () => {
                if (itineraryData) window.exportItineraryToPdf(itineraryData);
            };
        }

        // 工具列的分享按鈕：私人 -> 分享；已分享 -> 選單 (複製連結、停止分享)
        const btnShareToolbar = document.getElementById('btn-share-toolbar');
        if (btnShareToolbar) {
            btnShareToolbar.onclick = () => {
                const info = currentShareInfo;
                if (!info || info.fileId !== window.currentLoadedFileId) return;
                voyaDrive.handleShareClick(btnShareToolbar, info.fileId, info.shared, (state) => updateShareInfo(info.fileId, state));
            };
        }

        // 檢查權限顯示按鈕
        checkPermissionsAndToggleUI();

        // 4. 載入預設 Day
        const savedDay = parseInt(localStorage.getItem('selectedDay')) || 1;
        const startDay = itineraryData.days.some(d => d.day_number === savedDay) ? savedDay : itineraryData.days[0].day_number;
        switchDay(startDay);

    } catch (error) {
        if (isStale()) return;
        console.error("載入行程失敗:", error);
        // 讀取失敗：清掉上一個行程的資料、標題和所有操作入口，只留錯誤訊息和重試
        clearLoadedItinerary();
        if (dayContentArea) {
            // error.message 可能含行程檔最上層 error 欄位的內容，必須跳脫
            const loggedInNow = typeof voyaAuth !== 'undefined' && voyaAuth.isLoggedIn();
            dayContentArea.innerHTML = (error && error.notShared) ? `
                <div class="p-8 bg-slate-50 text-slate-700 rounded-xl font-bold text-center shadow-sm">
                    <i class="fa-solid fa-lock text-3xl mb-3 block text-slate-400"></i>
                    ${voyaSafe.escapeHtml(NOT_SHARED_MSG)}
                    ${loggedInNow ? '' : `<span class="text-sm font-normal text-slate-500 mt-2 block">${voyaSafe.escapeHtml(NOT_SHARED_LOGIN_HINT)}</span>`}
                    <button type="button" id="btn-retry-load" class="mt-4 bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm">重新整理</button>
                </div>
            ` : `
                <div class="p-8 bg-rose-50 text-rose-600 rounded-xl font-bold text-center shadow-sm">
                    <i class="fa-solid fa-circle-exclamation text-3xl mb-3 block"></i>
                    載入行程資料失敗！<br>
                    <span class="text-sm font-normal text-rose-400 mt-2 block">錯誤原因: ${voyaSafe.escapeHtml(error && error.message)}</span>
                    <span class="text-xs font-normal text-slate-400 mt-1 block">請檢查網址參數 ?data= 是否正確，或稍後重試。</span>
                    <button type="button" id="btn-retry-load" class="mt-4 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm">重試</button>
                </div>
            `;
            const retryBtn = document.getElementById('btn-retry-load');
            if (retryBtn) retryBtn.addEventListener('click', () => init(true));
        }
        checkPermissionsAndToggleUI();
    }
}

// 頁面載入由 Router 來控制是否執行 initItineraryView，不再預設載入範本
window.initItineraryView = init;
window.getItineraryData = () => itineraryData;
window.renderItineraryData = (data) => {
    if (!data) return;
    // 重畫的資料可能來自編輯、復原、AI：day_number 不是正整數就不畫
    const invalidMsg = voyaSafe.validateItineraryData(data);
    if (invalidMsg) {
        console.error('拒絕顯示行程:', invalidMsg);
        if (window.voyaDrive) voyaDrive.showToast(invalidMsg, 'error', 5000);
        return;
    }
    itineraryData = data;
    itineraryData.meta = itineraryData.meta || {};
    itineraryData.days = itineraryData.days || [];

    document.title = itineraryData.meta.title || "VoyaGen 旅遊行程";
    const titleEl = document.getElementById('trip-title');
    if (titleEl) {
        titleEl.innerText = itineraryData.meta.title || "";
    }
    const subtitleEl = document.getElementById('trip-subtitle');
    if (subtitleEl) {
        subtitleEl.innerText = itineraryData.meta.subtitle || "✦ 旅遊行程 ✦";
    }
    const dateEl = document.getElementById('trip-date');
    if (dateEl) {
        dateEl.innerText = itineraryData.meta.date_range || "";
    }
    const routeEl = document.getElementById('trip-route');
    const dividerEl = document.getElementById('trip-divider');
    if (routeEl) {
        routeEl.innerText = itineraryData.meta.route || "";
        if (itineraryData.meta.route) {
            routeEl.classList.remove('hidden');
            if (dividerEl) dividerEl.classList.remove('hidden');
        }
    }
    const updateEl = document.getElementById('trip-update');
    if (updateEl) {
        updateEl.innerText = `最後更新：${itineraryData.meta.last_updated || '無'}`;
    }

    applyTheme(itineraryData.meta.theme || {});

    const sidebar = document.getElementById('day-sidebar');
    if (sidebar) {
        const daysList = itineraryData.days || [];
        const isEdit = (window.voyaEditor && typeof window.voyaEditor.isEditMode === 'function' && window.voyaEditor.isEditMode());

        let sidebarHtml = daysList.map(day => {
            const dayNo = voyaSafe.toPositiveInt(day.day_number);
            const dayControls = isEdit ? `
                <div class="flex items-center gap-1 ml-2 shrink-0">
                    <span onclick="voyaEditor.moveDay(${dayNo}, -1, event)" class="px-1.5 py-0.5 text-slate-400 hover:text-slate-800 hover:bg-slate-200/80 rounded transition-colors text-[10px]" title="前移天數">
                        <i class="fa-solid fa-chevron-left md:hidden"></i>
                        <i class="fa-solid fa-chevron-up hidden md:inline"></i>
                    </span>
                    <span onclick="voyaEditor.moveDay(${dayNo}, 1, event)" class="px-1.5 py-0.5 text-slate-400 hover:text-slate-800 hover:bg-slate-200/80 rounded transition-colors text-[10px]" title="後移天數">
                        <i class="fa-solid fa-chevron-right md:hidden"></i>
                        <i class="fa-solid fa-chevron-down hidden md:inline"></i>
                    </span>
                    <span onclick="voyaEditor.deleteDay(${dayNo}, event)" class="px-1.5 py-0.5 text-rose-400 hover:text-rose-600 hover:bg-rose-100/80 rounded transition-colors text-[10px]" title="刪除整天"><i class="fa-solid fa-trash-can"></i></span>
                </div>
            ` : '';

            const dragAttrs = isEdit ? `draggable="true" ondragstart="voyaEditor.handleDayTabDragStart(event, ${dayNo})" ondragend="voyaEditor.handleDayTabDragEnd(event)"` : '';

            return `
                <button onclick="switchDay(${dayNo})" id="btn-day${dayNo}" ${dragAttrs} ondragover="event.preventDefault(); this.classList.add('bg-amber-100', 'border-amber-400');" ondragleave="this.classList.remove('bg-amber-100', 'border-amber-400');" ondrop="this.classList.remove('bg-amber-100', 'border-amber-400'); voyaEditor.handleDayTabDrop(event, ${dayNo}); voyaEditor.handleDropOnDay(event, ${dayNo});" class="day-btn flex-shrink-0 text-left px-4 py-3 rounded-xl border border-slate-100 font-medium text-slate-600 hover:bg-slate-50 transition-all cursor-pointer">
                    <div class="flex items-center justify-between">
                        <div>
                            Day ${dayNo}
                            <span class="block text-xs font-normal opacity-80 mt-0.5">${voyaSafe.escapeHtml(day.day_title)}</span>
                        </div>
                        ${dayControls}
                    </div>
                </button>
            `;
        }).join("");

        if (isEdit) {
            sidebarHtml += `
                <button onclick="voyaEditor.addDay()" class="day-btn flex-shrink-0 text-center px-4 py-3 rounded-xl border border-dashed border-slate-300 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300 font-bold transition-all text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm">
                    <i class="fa-solid fa-plus text-xs"></i>
                    新增天數
                </button>
            `;
        }

        sidebar.innerHTML = sidebarHtml;
    }

    checkPermissionsAndToggleUI();

    // 重畫後留在原本選的那一天；那一天已不存在 (例如被刪掉) 才回到第一天
    const savedDay = parseInt(localStorage.getItem('selectedDay')) || 1;
    const startDay = itineraryData.days.some(d => d.day_number === savedDay)
        ? savedDay
        : (itineraryData.days.length > 0 ? itineraryData.days[0].day_number : 1);
    switchDay(startDay);
};

// 查詢並於 Console 列出所有目前專案可調用的 Gemini 模型
async function logAvailableModels() {
    const isLogged = typeof voyaAuth !== 'undefined' && voyaAuth.isLoggedIn();
    if (!isLogged) return;
    const token = voyaAuth.getAccessToken();
    if (!token) return;

    try {
        const apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models';
        const requestHeaders = {
            'Authorization': `Bearer ${token}`
        };
        const clientId = (typeof VOYA_CONFIG !== 'undefined') ? VOYA_CONFIG.DEFAULT_CLIENT_ID : '';
        const projectIdMatch = clientId.match(/^(\d+)-/);
        if (projectIdMatch) {
            requestHeaders['x-goog-user-project'] = projectIdMatch[1];
        }

        const res = await fetch(apiUrl, { headers: requestHeaders });
        if (res.ok) {
            const data = await res.json();
            console.log('🤖 [VoyaGen] 偵測到可調用的 Gemini 模型列表:', data.models || data);
        } else {
            console.warn(`🤖 [VoyaGen] 無法獲取 Gemini 模型列表 (${res.status}):`, await res.text());
        }
    } catch (err) {
        console.error('🤖 [VoyaGen] 獲取 Gemini 模型列表出錯:', err);
    }
}

// 切換 AI 助理對話側邊欄 (Drawer)
function toggleAiDrawer(show = null) {
    const drawer = document.getElementById('ai-drawer');
    const handleIcon = document.getElementById('ai-drawer-handle-icon');
    const sideHandle = document.getElementById('ai-drawer-side-handle');
    if (!drawer) return;

    const isHidden = drawer.classList.contains('translate-x-full');
    let shouldShow = (show !== null) ? show : isHidden;

    // 唯讀時不能打開 AI 助理，也不查模型清單；關閉照常
    const writable = !!window.currentLoadedFileId && typeof voyaAuth !== 'undefined' && voyaAuth.isLoggedIn();
    if (shouldShow && !writable) {
        if (!isHidden) shouldShow = false; // 已經開著就收起來
        else return;
    }

    if (shouldShow) {
        drawer.classList.remove('translate-x-full');
        if (handleIcon) handleIcon.className = 'fa-solid fa-chevron-right text-slate-500 text-xs';
        if (sideHandle) sideHandle.setAttribute('data-tooltip-left', '收折對話框');

        // 異步列出可用模型至 console log
        logAvailableModels();
    } else {
        drawer.classList.add('translate-x-full');
        if (handleIcon) handleIcon.className = 'fa-solid fa-wand-magic-sparkles text-sky-600 text-sm';
        if (sideHandle) sideHandle.setAttribute('data-tooltip-left', 'AI 旅遊對話助理');
    }
}
window.toggleAiDrawer = toggleAiDrawer;

// 處理 AI 對話發送
function handleAiChatSubmit() {
    const input = document.getElementById('ai-chat-input');
    if (!input || !input.value.trim()) return;
    const text = input.value.trim();
    if (window.voyaGenerator && typeof window.voyaGenerator.chatModifyWithAI === 'function') {
        window.voyaGenerator.chatModifyWithAI(text);
    }
}
window.handleAiChatSubmit = handleAiChatSubmit;

// 暴露權限與複製全域工具
window.voyaRender = {
    checkPermissionsAndToggleUI,
    resetViewerState,
    dropWriteAccess,
    showDetachedItinerary,
    resumeCopyAfterLogin,
    cancelPendingCopy,
    updateShareInfo,
    openSavedItinerary,
    copyCurrentItineraryToMyDrive,
    downloadCurrentYaml,
    toggleAiDrawer,
    handleAiChatSubmit
};

// 核心匯出 PDF 列印邏輯 (支援單個與批次)
window.exportItineraryToPdf = async function(itineraryOrList) {
    const esc = voyaSafe.escapeHtml;
    // 結構不合格 (例如 day_number 不是正整數) 的行程不匯出，並提示原因
    const itineraries = (Array.isArray(itineraryOrList) ? itineraryOrList : [itineraryOrList]).filter(it => {
        const invalidMsg = voyaSafe.validateItineraryData(it);
        if (invalidMsg && window.voyaDrive) voyaDrive.showToast(`略過無法匯出的行程：${invalidMsg}`, 'error', 5000);
        return !invalidMsg;
    });
    const printArea = document.getElementById('print-all-days-area');
    if (!printArea || itineraries.length === 0) return;

    const originalTheme = (typeof itineraryData !== 'undefined' && itineraryData?.meta?.theme) ? itineraryData.meta.theme : null;
    const originalTitle = document.title;

    const showTransfers = localStorage.getItem('showTransfers') !== 'false';
    if (!showTransfers) {
        document.body.classList.add('hide-transfers-print');
    } else {
        document.body.classList.remove('hide-transfers-print');
    }

    for (let i = 0; i < itineraries.length; i++) {
        const itinerary = itineraries[i];
        const meta = itinerary.meta || {};
        const days = itinerary.days || [];

        if (typeof applyTheme === 'function') {
            applyTheme(meta.theme || {});
        }
        document.title = meta.title || "VoyaGen 旅遊行程";

        let htmlContent = `
            <div class="print-itinerary-section">
                <div class="print-cover">
                    <h1>${esc(meta.title || "VoyaGen 旅遊行程")}</h1>
                    <p>${esc(meta.subtitle || "✦ 旅遊行程 ✦")}</p>
                    <div class="flex items-center justify-center gap-4 text-sm mt-4 flex-wrap">
                        <span><i class="fa-regular fa-calendar mr-1.5"></i>${esc(meta.date_range)}</span>
                        ${meta.route ? `<span class="opacity-50">|</span><span><i class="fa-solid fa-route mr-1.5"></i>${esc(meta.route)}</span>` : ""}
                    </div>
                </div>
        `;

        for (const day of days) {
            const timeline = day.timeline || day.items || day.activities || [];
            const timelineHtml = timeline.map(item => {
                if (item.type === "split") {
                    return renderSplitHtml(item);
                } else {
                    return renderItemHtml(item);
                }
            }).join("");

            htmlContent += `
                <div class="print-day-section">
                    <div class="mb-6 border-b pb-4 border-slate-100">
                        <div class="text-amber-600 font-bold text-sm tracking-widest font-mono uppercase mb-1">${esc(day.date_label || `Day ${day.day_number}`)}</div>
                        <h2 class="text-2xl font-black text-indigo-900 tracking-tight">${esc(day.day_title)}</h2>
                    </div>
                    <div class="print-timeline-container relative pl-4 border-l-2">
                        ${timelineHtml}
                    </div>
                </div>
            `;
        }

        htmlContent += `</div>`;
        printArea.innerHTML = htmlContent;

        window.print();
        await new Promise(resolve => setTimeout(resolve, 500));
    }

    if (originalTheme && typeof applyTheme === 'function') {
        applyTheme(originalTheme);
    }
    document.title = originalTitle;
    document.body.classList.remove('hide-transfers-print');
    printArea.innerHTML = '';
};
