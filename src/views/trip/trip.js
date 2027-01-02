import { bumpLoadSeq, currentLoadedKey, currentShareInfo, detachedActive, getWritableFileId, itineraryData, loadSeq, setCurrentLoadedKey, setCurrentShareInfo, setDetachedActive, setItineraryData, setWritableFileId, undoHistory, voyaSession } from '../../services/store.js';
import { NOT_SHARED_LOGIN_HINT, NOT_SHARED_MSG, checkDriveAccess, isRateLimited403, readViaProxy, voyaDrive } from '../../services/drive.js';
import { recordStateAndSave, voyaEditor } from './editor.js';
import { confirmLeaveIfUnsaved, saver } from '../../services/saver.js';
import { navigateTo } from '../../router.js';
import { voyaAuth } from '../../services/auth.js';
import { showToast } from '../../ui/toast.js';
import { endSentence, isValidDriveId, validateItineraryData } from '../../data/validate.js';
import { voyaYaml } from '../../data/yaml.js';
import { formatDateRange, unwrapItinerary } from '../../data/itinerary.js';
import { normalizeDataUrl, voyaUrl } from '../../data/url.js';
import { voyaSafe } from '../../ui/html.js';
import { applyTheme } from '../../ui/theme.js';
import { switchDay, toggleTransfers } from './timeline.js';
import { exportItineraryToPdf } from './print.js';
import { handleShareClick } from '../library.js';
import { bindActions, positiveIntParam } from '../../ui/actions.js';
import { registerUiHooks } from '../../services/ui-hooks.js';

// 分享或停止分享之後 (行程庫或工具列)，把重新讀到的狀態套到行程頁
function updateShareInfo(fileId, state) {
    if (!currentShareInfo || currentShareInfo.fileId !== fileId || !state) return;
    setCurrentShareInfo({ fileId, canShare: !!state.canShare, shared: (state.shared === true || state.shared === false) ? state.shared : null });
    checkPermissionsAndToggleUI();
}

// 行程頁用到暫存時，分享狀態可能已經在行程庫改過：先顯示「無法確認」，再重新讀
async function refreshCurrentShareInfo() {
    const info = currentShareInfo;
    if (!info) return;
    setCurrentShareInfo({ ...info, shared: null });
    checkPermissionsAndToggleUI();
    const fresh = await voyaDrive.refreshShareState(info.fileId);
    updateShareInfo(info.fileId, fresh);
}

// 頂部起訖日期：由 start_date 和天數算出；沒有 start_date 就整塊隱藏 (不留空白)
function showTripDate(el) {
    if (!el) return;
    const text = formatDateRange(itineraryData.meta.start_date, itineraryData.days.length);
    el.innerText = text;
    el.classList.toggle('hidden', !text);
}

// 頂部的副標題、路線與編輯提示。副標題或路線是空的：檢視模式照舊 (副標題用「旅遊行程」、路線整塊隱藏)；
// 編輯模式改在原位置顯示淡色的「新增副標題」「新增路線」(只是畫面提示，不會寫進行程資料)。
// 編輯模式下，標題、副標題、日期、路線後面加淡色鉛筆圖示 (可以點)。要在標題與日期都寫好之後呼叫。
function paintHeaderExtras() {
    const meta = (itineraryData && itineraryData.meta) || {};
    const edit = voyaEditor.isEditMode();

    const subtitleEl = document.getElementById('trip-subtitle');
    if (subtitleEl) {
        const hint = edit && !meta.subtitle;
        subtitleEl.textContent = meta.subtitle ? `✦ ${meta.subtitle} ✦` : (hint ? '新增副標題' : '✦ 旅遊行程 ✦');
        subtitleEl.classList.toggle('opacity-60', hint);
    }

    const routeEl = document.getElementById('trip-route');
    const dividerEl = document.getElementById('trip-divider');
    if (routeEl) {
        const hint = edit && !meta.route;
        routeEl.textContent = meta.route || (hint ? '新增路線' : '');
        routeEl.classList.toggle('opacity-60', hint);
        routeEl.classList.toggle('hidden', !meta.route && !hint);
        if (dividerEl) dividerEl.classList.toggle('hidden', !meta.route && !hint);
    }

    for (const id of ['trip-title', 'trip-subtitle', 'trip-date', 'trip-route']) {
        const el = document.getElementById(id);
        if (!el || !edit || el.classList.contains('hidden')) continue;
        const pencil = document.createElement('i');
        pencil.className = 'edit-pencil fa-solid fa-pen text-xs opacity-40 ml-2';
        el.appendChild(pencil);
    }
}

// 目前顯示的行程對應的網址 (不含 #)；取消換行程時把網址換回來
let loadedLocation = '';

// 取得網址參數
function getQueryParam(name) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(name);
}

/**
 * 關掉所有寫入：可寫的檔案 ID、編輯模式、復原紀錄。
 * 換檔、換帳號、讀檔失敗、登出時呼叫。
 */
function resetWriteState() {
    setWritableFileId(null);
    setCurrentShareInfo(null);
    // 之前開始的動作 (編輯視窗、開檔) 都因此作廢
    voyaSession.bumpView();
    undoHistory.clear();
    saver.clear(); // 排隊中的存檔與存檔狀態一起清空 (不同行程或帳號不補寫)
    voyaEditor.closeItemEditModal();
    if (voyaEditor.isEditMode()) {
        voyaEditor.toggleEditMode(false, false);
    }
}

/**
 * 清掉目前顯示的行程：資料、開檔暫存、標題、側欄、可寫狀態。之後畫面上沒有可以複製、下載、列印或編輯的行程。
 */
function clearLoadedItinerary() {
    setItineraryData(null);
    setCurrentLoadedKey(null);
    setDetachedActive(false);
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
    bumpLoadSeq();
    clearLoadedItinerary();
    const dayContentArea = document.getElementById('day-content-area');
    if (dayContentArea) dayContentArea.innerHTML = '';
}

/**
 * 登入到期時由 auth.js 呼叫：畫面上的行程留著，只關掉寫入入口 (編輯模式、復原、分享)。
 * 可寫的檔案 ID 綁在舊權杖上 (services/store.js)，權杖清掉後本來就讀不到；編輯視窗不關，按儲存會提示登入已過期。
 */
function dropWriteAccess() {
    setCurrentShareInfo(null);
    if (voyaEditor.isEditMode()) {
        voyaEditor.toggleEditMode(false, true);
    }
    checkPermissionsAndToggleUI();
}

/**
 * 顯示一份還沒對應到「已確認可寫的檔案」的行程 (沒有對應雲端檔案的行程)：唯讀，不會寫回原本打開的檔案。
 */
function showDetachedItinerary(data) {
    bumpLoadSeq();
    resetWriteState();
    setCurrentLoadedKey(null);
    setDetachedActive(true);
    renderItineraryData(data);
    setDetachedActive(!!itineraryData);
    checkPermissionsAndToggleUI();
    // 網址不再指向任何檔案，畫面和網址才對得上
    window.history.replaceState(null, '', `${window.location.pathname}#viewer`);
}

/**
 * 存檔成功後打開那個新檔：網址的 ?data= 指向新檔，然後從 Drive 讀回內容並重新確認可否編輯。
 */
// 新建的行程打開後直接進入編輯模式：openSavedItinerary 設旗標，init 讀檔成功後用掉
let openInEditMode = false;

function openSavedItinerary(directUrl, options = {}) {
    openInEditMode = options.edit === true;
    bumpLoadSeq();
    setDetachedActive(false);
    window.history.pushState(null, '', `${window.location.pathname}?data=${encodeURIComponent(directUrl)}#viewer`);
    navigateTo('viewer');
}

/**
 * 檢查與控制 Viewer 工具列權限按鈕 (編輯 / Undo / 複製至雲端硬碟)
 */
function checkPermissionsAndToggleUI() {
    const isLogged = voyaAuth.isLoggedIn();
    const dataParam = getQueryParam('data') || '';

    const btnEdit = document.getElementById('btn-toggle-edit-mode');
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
    // 沒有對應檔案的行程沒有可以分享的網址
    // 分享按鈕：只有能改這個檔分享設定的人看得到 (沒有對應檔案、唯讀打開別人的行程時都藏起來)
    const shareBtn = document.getElementById('btn-share-toolbar');
    const share = (hasData && !detachedActive && currentShareInfo && currentShareInfo.fileId === getWritableFileId()) ? currentShareInfo : null;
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
        [btnEdit, btnUndo, btnCopy].forEach(el => { if (el) el.classList.add('hidden'); });
        return;
    }

    if (getWritableFileId() && isLogged) {
        // 使用者有登入且載入了自己的 Drive 檔案 -> 顯示 編輯與 Undo，隱藏複製
        if (btnEdit) btnEdit.classList.remove('hidden');
        if (btnCopy) btnCopy.classList.add('hidden');
    } else {
        // 外部公開連結、預設範本或未登入 -> 隱藏 編輯與 Undo，顯示副本複製引導
        // 唯讀：若上一個檔案留著編輯模式，一併關掉 (不重畫，呼叫端接著會重畫)
        if (voyaEditor.isEditMode()) {
            voyaEditor.toggleEditMode(false, false);
        }
        if (btnEdit) btnEdit.classList.add('hidden');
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

/**
 * 登入成功後由 auth.js 呼叫。登入到期或登出前還有沒存好的修改 (job：saver.detach() 交出的最新一份)，
 * 而且現在還在同一個行程頁：重新載入這個行程，確認是同一個帳號、同一個可編輯的檔案，再把最新的修改存一次。
 * 換了帳號就不補寫。回傳 true 表示接手了 (auth.js 不再跳到行程庫)。
 */
function resumeSaveAfterLogin(job, profileReady) {
    if (!job || !job.account || !isOnViewer() || getQueryParam('data') !== job.context) return false;
    (async () => {
        await init(true); // 走現有的路：重新讀檔並確認可否編輯
        try { await profileReady; } catch (e) { return; }
        const profile = voyaAuth.getUserProfile();
        if (!profile || profile.email !== job.account) return; // 不同帳號：不補寫
        if (!itineraryData || !job.fileId || getWritableFileId() !== job.fileId) return;
        if (!isOnViewer() || getQueryParam('data') !== job.context) return;
        recordStateAndSave(job.data);
    })();
    return true;
}

async function copyCurrentItineraryToMyDrive() {
    const isLogged = voyaAuth.isLoggedIn();

    if (!isLogged) {
        const dataParam = getQueryParam('data');
        pendingCopyIntent = (itineraryData && dataParam) ? { dataParam, at: Date.now() } : null;
        voyaAuth.toastLoginNeeded('請先登入以複製至雲端硬碟', 'info');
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
        progressToast = showToast(`正在複製「${title}」…`, 'info', 0);

        const result = await voyaDrive.saveItineraryToDrive(itineraryData);
        if (progressToast) progressToast.remove();
        if (!voyaSession.isSameLogin(ctx)) {
            if (run && copyInFlight && copyInFlight !== run) return; // 新帳號已經在複製自己的那一份
            voyaAuth.toastLoginNeeded('登入狀態已變更，請重新載入頁面。', 'info', 6000);
            return;
        }
        showToast('已複製至您的雲端硬碟', 'success');

        // 打開新建立的副本檔案
        openSavedItinerary(result.directUrl);
    } catch (err) {
        if (progressToast) progressToast.remove();
        console.error('複製行程失敗:', err);
        if (!voyaSession.isSameLogin(ctx) && run && copyInFlight && copyInFlight !== run) return; // 舊帳號那次：不打擾新帳號
        showToast(endSentence(`複製失敗：${err.message}`), 'error');
    }
}

/**
 * 下載當前行程為 YAML 格式檔案
 */
function downloadCurrentYaml() {
    if (!itineraryData) return;

    const yamlStr = voyaYaml.dumpYaml(itineraryData);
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

    showToast('🎉 已下載行程檔', 'success');
}

// 從 URL 載入資料並初始化網頁 (支援 JSON 與 YAML 自動相容)
export async function init(forceReload = false) {
    const rawDataUrl = getQueryParam('data') || 'templates/itinerary.yaml';
    const dataUrl = normalizeDataUrl(rawDataUrl);
    const dayContentArea = document.getElementById('day-content-area');

    // 開檔暫存的鍵包含登入權杖：換帳號 (或登入、登出) 後同一個連結會重新讀檔並重新查可否編輯
    const tokenNow = voyaAuth.getAccessToken();
    const loadKey = `${dataUrl}|${tokenNow || ''}`;

    // 畫面上是沒有對應檔案的行程 (沒有對應雲端檔案)，而且網址沒有指向其他檔案：保留它
    if (!forceReload && detachedActive && itineraryData && !getQueryParam('data')) {
        bumpLoadSeq(); // 讓更早送出的開檔請求作廢
        checkPermissionsAndToggleUI();
        return;
    }

    if (!forceReload && currentLoadedKey === loadKey && itineraryData) {
        bumpLoadSeq(); // 用到暫存也要讓更早送出的開檔請求作廢
        checkPermissionsAndToggleUI();
        refreshCurrentShareInfo(); // 分享狀態不用之前記住的
        return;
    }

    // 要換到別的行程、而這一個還有修改沒存好：先詢問；取消就留在原行程 (網址換回原行程的)
    if (!forceReload && itineraryData && currentLoadedKey !== loadKey && !confirmLeaveIfUnsaved()) {
        if (loadedLocation) window.history.replaceState(null, '', loadedLocation + window.location.hash);
        return;
    }

    // 同時有多個開檔請求時，只採用最後一個的結果
    const mySeq = bumpLoadSeq();

    // 換檔或換帳號：先清掉上一個行程 (資料、標題、可寫狀態、復原、編輯視窗)，
    // 載入期間畫面上沒有舊內容可以複製、下載或編輯
    if (currentLoadedKey !== loadKey || detachedActive) {
        clearLoadedItinerary();
        // 讀檔期間先用中性的「經典」配色，行程的主題讀到後再換上，避免先閃一下別的顏色
        applyTheme({ primary: 'classic' });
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
        const fileId = voyaUrl.driveFileIdFromUrl(dataUrl);
        if (fileId && !isValidDriveId(fileId)) {
            throw new Error('網址裡的 Google Drive 檔案 ID 格式不正確。');
        }

        // 沒確認可以寫的檔案一律唯讀：先清掉，只有 Drive 回報可編輯時才會在下面設回來
        setWritableFileId(null);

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
                // 限流或額度：留在 Drive 這條路，請使用者稍後重試，不改用 GAS 代理
                console.warn('Drive 限制請求次數 (HTTP 403)');
                throw new Error('請求過於頻繁，請稍後再試。');
            }
            if (isStale()) return;
            if (response.status === 403 || response.status === 404) {
                viaPublic = true;
                parsed = await readViaProxy(fileId); // 不帶憑證
                if (isStale()) return;
            } else if (!response.ok) {
                // 401、限流、伺服器錯誤：不改用 GAS 代理，顯示可以重試的訊息
                throw new Error(`HTTP 錯誤: ${response.status}`);
            } else {
                const rawText = await response.text();
                if (isStale()) return;
                parsed = voyaYaml.parseYamlOrJson(rawText);
            }
        } else if (fileId) {
            // 沒登入：用 GAS 代理
            viaPublic = true;
            parsed = await readViaProxy(fileId);
            if (isStale()) return;
        } else {
            const response = await fetch(finalUrl, { headers });
            if (isStale()) return;
            if (!response.ok) throw new Error(`HTTP 錯誤: ${response.status}`);
            const rawText = await response.text();
            if (isStale()) return;
            // 使用 voyaYaml 解析 (無縫相容 JSON 與 YAML)
            parsed = voyaYaml.parseYamlOrJson(rawText);
        }

        // 相容性拆包
        parsed = unwrapItinerary(parsed); // 外層其他欄位併到最上層保留

        // 開檔前先檢查結構，不合格就拒絕 (通過才會取代目前顯示的行程)
        const invalidMsg = validateItineraryData(parsed);
        if (invalidMsg) throw new Error(invalidMsg);

        // 只有 Drive 明確回報可以編輯，才開啟編輯、復原與存檔
        // 用 GAS 代理讀到的是別人分享的檔：唯讀，不給可寫的 ID
        let writableId = null;
        let shareInfo = null;
        if (fileId && token && !viaPublic) {
            const access = await checkDriveAccess(fileId, token);
            if (isStale()) return;
            writableId = access.canEdit ? fileId : null;
            if (writableId && access.canShare) shareInfo = { fileId, canShare: true, shared: (access.shared === true || access.shared === false) ? access.shared : null };
        }

        // 到這裡才把「帳號 + 檔案 + 資料」一起換成這一次的結果
        setItineraryData(parsed);
        undoHistory.clear();          // 新開的行程有自己的復原紀錄
        undoHistory.setBaseline(parsed);
        setCurrentLoadedKey(loadKey);
        loadedLocation = window.location.pathname + window.location.search;
        setDetachedActive(false);
        voyaSession.bumpView();
        voyaSession.setWritable(writableId, ctx.login);
        setCurrentShareInfo(shareInfo);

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
        showTripDate(document.getElementById('trip-date'));
        paintHeaderExtras();

        document.getElementById('trip-update').innerText = `最後更新：${itineraryData.meta.last_updated || '無'}`;

        applyTheme(itineraryData.meta.theme || 'classic');

        // 2. 初始化側邊欄
        const sidebar = document.getElementById('day-sidebar');
        if (sidebar) {
            const daysList = itineraryData.days || [];
            // 第幾天就是順序 (從 1 起算)；day_title 是純文字
            sidebar.innerHTML = daysList.map((day, i) => `
                <button${voyaSafe.actionAttrs('day-tab', { day: i + 1 })} id="btn-day${i + 1}" class="day-btn flex-shrink-0 text-left px-4 py-3 rounded-xl border border-slate-100 font-medium text-slate-600 hover:bg-slate-50 transition-all">
                    Day ${i + 1}
                    <span class="block text-xs font-normal opacity-80 mt-0.5">${voyaSafe.escapeHtml(day.day_title)}</span>
                </button>
            `).join("");
            updateDayFade();
        }

        // 3. 綁定開關事件與工具欄
        const toggleEl = document.getElementById('transfer-toggle');
        if (toggleEl) {
            toggleEl.addEventListener('change', toggleTransfers);
        }

        const btnPdfToolbar = document.getElementById('btn-export-pdf-toolbar');
        if (btnPdfToolbar) {
            btnPdfToolbar.onclick = () => {
                if (itineraryData) exportItineraryToPdf(itineraryData);
            };
        }

        // 工具列的分享按鈕：私人 -> 分享；已分享 -> 選單 (複製連結、停止分享)
        const btnShareToolbar = document.getElementById('btn-share-toolbar');
        if (btnShareToolbar) {
            btnShareToolbar.onclick = () => {
                const info = currentShareInfo;
                if (!info || info.fileId !== getWritableFileId()) return;
                handleShareClick(btnShareToolbar, info.fileId, info.shared, (state) => updateShareInfo(info.fileId, state));
            };
        }

        // 檢查權限顯示按鈕
        checkPermissionsAndToggleUI();

        // 4. 載入預設 Day
        const savedDay = parseInt(localStorage.getItem('selectedDay')) || 1;
        const startDay = (savedDay >= 1 && savedDay <= itineraryData.days.length) ? savedDay : 1;
        switchDay(startDay);

        // 新建的行程：只有這個檔確定可以編輯才進入編輯模式
        if (openInEditMode) {
            openInEditMode = false;
            if (getWritableFileId() && voyaAuth.isLoggedIn()) voyaEditor.toggleEditMode(true);
        }

    } catch (error) {
        if (isStale()) return;
        openInEditMode = false;
        console.error("載入行程失敗:", error);
        // 讀取失敗：清掉上一個行程的資料、標題和所有操作入口，只留錯誤訊息和重試
        clearLoadedItinerary();
        if (dayContentArea) {
            // error.message 可能含行程檔最上層 error 欄位的內容，必須跳脫
            const loggedInNow = voyaAuth.isLoggedIn();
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

export const renderItineraryData = (data) => {
    if (!data) return;
    // 重畫的資料可能來自編輯、復原：結構不合格就不畫
    const invalidMsg = validateItineraryData(data);
    if (invalidMsg) {
        console.error('拒絕顯示行程:', invalidMsg);
        showToast(invalidMsg, 'error', 5000);
        return;
    }
    setItineraryData(data);
    itineraryData.meta = itineraryData.meta || {};
    itineraryData.days = itineraryData.days || [];

    document.title = itineraryData.meta.title || "VoyaGen 旅遊行程";
    const titleEl = document.getElementById('trip-title');
    if (titleEl) {
        titleEl.innerText = itineraryData.meta.title || "";
    }
    const dateEl = document.getElementById('trip-date');
    if (dateEl) {
        showTripDate(dateEl);
    }
    paintHeaderExtras();
    const updateEl = document.getElementById('trip-update');
    if (updateEl) {
        updateEl.innerText = `最後更新：${itineraryData.meta.last_updated || '無'}`;
    }

    applyTheme(itineraryData.meta.theme || 'classic');

    const sidebar = document.getElementById('day-sidebar');
    if (sidebar) {
        const daysList = itineraryData.days || [];
        const isEdit = (voyaEditor.isEditMode());

        let sidebarHtml = daysList.map((day, i) => {
            const dayNo = i + 1;
            const dayControls = isEdit ? `
                <div class="flex items-center gap-1 ml-2 shrink-0">
                    <span ${voyaSafe.actionAttrs('move-day', { day: dayNo, direction: -1 })} class="px-1.5 py-0.5 text-slate-400 hover:text-slate-800 hover:bg-slate-200/80 rounded transition-colors text-[10px]" title="前移天數">
                        <i class="fa-solid fa-chevron-left md:hidden"></i>
                        <i class="fa-solid fa-chevron-up hidden md:inline"></i>
                    </span>
                    <span ${voyaSafe.actionAttrs('move-day', { day: dayNo, direction: 1 })} class="px-1.5 py-0.5 text-slate-400 hover:text-slate-800 hover:bg-slate-200/80 rounded transition-colors text-[10px]" title="後移天數">
                        <i class="fa-solid fa-chevron-right md:hidden"></i>
                        <i class="fa-solid fa-chevron-down hidden md:inline"></i>
                    </span>
                    <span ${voyaSafe.actionAttrs('delete-day', { day: dayNo })} class="px-1.5 py-0.5 text-slate-500 hover:text-rose-600 hover:bg-rose-100/80 rounded transition-colors text-[10px]" title="刪除整天"><i class="fa-solid fa-trash-can"></i></span>
                </div>
            ` : '';

            const dragAttrs = isEdit ? `draggable="true"` : '';

            return `
                <button${voyaSafe.actionAttrs('day-tab', { day: dayNo })} id="btn-day${dayNo}" ${dragAttrs} class="day-btn flex-shrink-0 max-w-[70vw] md:max-w-none text-left px-4 py-3 rounded-xl border border-slate-100 font-medium text-slate-600 hover:bg-slate-50 transition-all cursor-pointer">
                    <div class="flex items-center justify-between">
                        <div class="min-w-0">
                            Day ${dayNo}
                            <span class="block truncate text-xs font-normal opacity-80 mt-0.5">${voyaSafe.escapeHtml(day.day_title)}</span>
                        </div>
                        ${dayControls}
                    </div>
                </button>
            `;
        }).join("");

        if (isEdit) {
            sidebarHtml += `
                <button data-action="add-day" class="day-btn flex-shrink-0 text-center px-4 py-3 rounded-xl border border-dashed border-slate-300 text-theme hover-soft-theme font-bold transition-all text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm">
                    <i class="fa-solid fa-plus text-xs"></i>
                    新增天數
                </button>
            `;
        }

        sidebar.innerHTML = sidebarHtml;
        updateDayFade();
    }

    checkPermissionsAndToggleUI();

    // 重畫後留在原本選的那一天；那一天已不存在 (例如被刪掉) 才回到第一天
    const savedDay = parseInt(localStorage.getItem('selectedDay')) || 1;
    const startDay = (savedDay >= 1 && savedDay <= itineraryData.days.length) ? savedDay : 1;
    switchDay(startDay);
};

// 手機寬度下天數分頁可橫向滑動時，右側顯示漸層提示 (已捲到最右則隱藏)
function updateDayFade() {
    const sidebar = document.getElementById('day-sidebar');
    const fade = document.getElementById('day-sidebar-fade');
    if (!sidebar || !fade) return;
    fade.classList.toggle('hidden', sidebar.scrollWidth - sidebar.clientWidth - sidebar.scrollLeft <= 4);
    if (!sidebar.dataset.fadeBound) {
        sidebar.dataset.fadeBound = '1';
        sidebar.addEventListener('scroll', updateDayFade, { passive: true });
        window.addEventListener('resize', updateDayFade);
        if (typeof window.ResizeObserver === 'function') new window.ResizeObserver(updateDayFade).observe(sidebar); // 畫面從隱藏變可見時重算
    }
}
// 權限與複製工具
export const voyaRender = {
    checkPermissionsAndToggleUI,
    resetViewerState,
    dropWriteAccess,
    showDetachedItinerary,
    resumeCopyAfterLogin,
    resumeSaveAfterLogin,
    cancelPendingCopy,
    updateShareInfo,
    openSavedItinerary,
    copyCurrentItineraryToMyDrive,
    downloadCurrentYaml
};

// 行程頁的按鈕：左側天數頁籤 (data-day)、工具列的複製與下載
const DAY_TAB_DROP_CLASSES = ['drop-tab-theme'];
// BEGIN actions
bindActions(document, {
    click: {
        'day-tab': (el) => { const day = positiveIntParam(el, 'day'); if (day !== null) switchDay(day); },
        'copy-to-drive': () => voyaRender.copyCurrentItineraryToMyDrive(),
        'download-yaml': () => voyaRender.downloadCurrentYaml(),
    },
    // 天數頁籤的拖曳：編輯模式下拖動頁籤換順序 (draggable)；項目或頁籤放到頁籤上，移到那一天
    dragstart: {
        'day-tab': (el, event) => { const day = positiveIntParam(el, 'day'); if (day !== null && el.getAttribute('draggable') === 'true') voyaEditor.handleDayTabDragStart(event, day); },
    },
    dragend: {
        'day-tab': (el, event) => { if (el.getAttribute('draggable') === 'true') voyaEditor.handleDayTabDragEnd(event); },
    },
    dragover: {
        'day-tab': (el, event) => { event.preventDefault(); el.classList.add(...DAY_TAB_DROP_CLASSES); },
    },
    dragleave: {
        'day-tab': (el) => el.classList.remove(...DAY_TAB_DROP_CLASSES),
    },
    drop: {
        'day-tab': (el, event) => {
            el.classList.remove(...DAY_TAB_DROP_CLASSES);
            const day = positiveIntParam(el, 'day');
            if (day === null) return;
            voyaEditor.handleDayTabDrop(event, day);
            voyaEditor.handleDropOnDay(event, day);
        },
    },
});
// END actions

// 服務層 (services/auth.js) 要操作行程頁 (登入到期、登出、登入後補存) 時，透過 ui-hooks 呼叫這裡
registerUiHooks({ viewer: voyaRender });
