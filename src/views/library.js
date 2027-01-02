/**
 * 行程庫畫面：行程卡片、勾選與批次操作、分享選單、下載與匯出。
 * 原本在 src/drive.js。
 */
import { assertSameLogin, bumpDashboardSeq, copyShareLink, dashboardSeq, deleteItineraryFromDrive, dropSignedInControls, fetchItineraryFromDrive, itineraryShareUrl, listItineraries, refreshShareState, shareItinerary, shareStateFromMeta, trashDriveFile, unshareItinerary } from '../services/drive.js';
import { showToast } from '../ui/toast.js';
import { voyaSession } from '../services/store.js';
import { voyaAuth } from '../services/auth.js';
import { voyaSafe } from '../ui/html.js';
import { isValidDriveId } from '../data/validate.js';
import { displayTitleOf } from '../data/filename.js';
import { voyaRender } from './trip/trip.js';
import { voyaYaml } from '../data/yaml.js';
import { exportItineraryToPdf } from './trip/print.js';
import { bindActions } from '../ui/actions.js';
import { registerUiHooks } from '../services/ui-hooks.js';
import { CONSENT_NOTICE_HTML, SCOPE_MISSING_HTML } from '../ui/consent-notice.js';
import { LOGIN_TITLE, loginBlockHtml } from '../ui/login-block.js';

// 已分享的行程：小選單讓人選「複製連結」或「停止分享」
function openSharedMenu(anchor, fileId, done) {
    document.querySelectorAll('.voya-share-menu').forEach(m => m.remove());
    const menu = document.createElement('div');
    menu.className = 'voya-share-menu fixed z-50 bg-white border border-slate-200 rounded-xl shadow-xl p-2 text-xs w-60';
    menu.innerHTML = `
        <button type="button" data-menu="copy" class="w-full text-left px-3 py-3 md:py-2 rounded-lg hover:bg-slate-100 font-bold text-slate-700"><i class="fa-solid fa-link mr-1.5"></i>複製連結</button>
        <button type="button" data-menu="stop" class="w-full text-left px-3 py-3 md:py-2 rounded-lg hover:bg-rose-50 font-bold text-rose-600"><i class="fa-solid fa-lock mr-1.5"></i>停止分享</button>
        <p class="px-3 pt-1 pb-1 text-[11px] text-slate-400 leading-snug">已被複製的內容無法收回。</p>
    `;
    const rect = anchor.getBoundingClientRect();
    menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - 250)))}px`;
    document.body.appendChild(menu);
    const close = () => { menu.remove(); document.removeEventListener('click', outside, true); };
    const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('click', outside, true), 0);
    menu.querySelector('[data-menu="copy"]').addEventListener('click', async () => { close(); await copyShareLink(fileId); });
    menu.querySelector('[data-menu="stop"]').addEventListener('click', async () => {
        close();
        let acted = false;
        try {
            acted = await unshareItinerary(fileId);
        } catch (err) {
            acted = true;
            console.error('停止分享失敗:', err);
            showToast(err.message, 'error', 6000);
        }
        if (acted) done(await refreshShareState(fileId)); // 不管成功或失敗，都顯示重新讀到的狀態
    });
    return menu;
}

// 分享按鈕被按：私人 -> 分享；已分享 -> 小選單。onChange 收到新的狀態
// 行程庫卡片和行程頁工具列共用。shared：true -> 小選單；false -> 分享；null (無法確認) -> 先重新查，還是不知道就停下。
// onChange(fresh)：分享或停止分享之後 (不管成功或失敗)，收到重新讀到的狀態
export async function handleShareClick(anchor, fileId, shared, onChange) {
    const done = (state) => { if (onChange) onChange(state); };
    if (shared !== true && shared !== false) {
        const fresh = await refreshShareState(fileId);
        if (!fresh.canShare) { done(fresh); return; }
        if (fresh.shared === null) {
            showToast('無法確認分享狀態，請稍後再試。', 'error', 6000);
            done(fresh);
            return;
        }
        shared = fresh.shared;
        done(fresh);
    }
    if (shared === true) {
        openSharedMenu(anchor, fileId, done);
        return;
    }
    let acted = false;
    try {
        acted = await shareItinerary(fileId);
    } catch (err) {
        acted = true;
        console.error('開啟分享失敗:', err);
        showToast(err.message, 'error', 6000);
    }
    if (acted) done(await refreshShareState(fileId));
}

// 5. 渲染 Dashboard 儀表板
// 行程庫上方一次性的說明，關掉後記在 localStorage，不再出現
const PRIVATE_NOTICE_KEY = 'voyagen_private_notice_dismissed';
function privateNoticeHtml() {
    if (localStorage.getItem(PRIVATE_NOTICE_KEY) === '1') return '';
    return `
        <div id="private-notice" class="col-span-full p-4 rounded-xl notice-brand-soft text-sm flex items-start gap-3">
            <i class="fa-solid fa-lock mt-0.5"></i>
            <p class="flex-1 leading-relaxed">行程預設為私人。如需分享，請點選「分享」。</p>
            <button type="button" id="private-notice-close" class="notice-brand-text text-xs font-bold px-2 py-1 min-h-11 min-w-11 -my-3 md:min-h-0 md:min-w-0 md:my-0 rounded-lg hover:bg-white/60" aria-label="關閉說明">關閉</button>
        </div>
    `;
}
function bindPrivateNotice(container) {
    const btn = container.querySelector('#private-notice-close');
    if (!btn) return;
    btn.addEventListener('click', () => {
        localStorage.setItem(PRIVATE_NOTICE_KEY, '1');
        const box = container.querySelector('#private-notice');
        if (box) box.remove();
    });
}

// 最近一次畫出來的行程卡片：data-file-id -> Drive 檔案 (只有 ID 格式正確的檔案有卡片)
let cardFiles = new Map();
// 每張卡片目前顯示的分享狀態：data-file-id -> { canShare, shared }；分享或停止分享後只更新這張卡片
let cardShare = new Map();

// 分享狀態 (已分享 / 私人 / 無法確認) 對應的徽章與按鈕外觀
const SHARE_BADGE_BASE = 'share-badge inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5 ml-2';
const SHARE_VIEWS = {
    shared: { badgeClass: 'text-emerald-700 bg-emerald-50 border border-emerald-200', badgeIcon: 'fa-globe', badgeText: '已分享', tooltip: '管理分享', btnIcon: 'fa-link', btnText: '連結' },
    private: { badgeClass: 'text-slate-500 bg-slate-50 border border-slate-200', badgeIcon: 'fa-lock', badgeText: '私人', tooltip: '分享', btnIcon: 'fa-share-nodes', btnText: '分享' },
    unknown: { badgeClass: 'text-amber-700 bg-amber-50 border border-amber-200', badgeIcon: 'fa-circle-question', badgeText: '無法確認', tooltip: '重試', btnIcon: 'fa-rotate', btnText: '重試' },
};
const shareView = (share) => SHARE_VIEWS[share.shared === true ? 'shared' : (share.shared === false ? 'private' : 'unknown')];

// 只更新這張卡片的分享徽章與分享按鈕 (原地改節點，其他卡片、勾選與捲動位置都不動)
function updateCardShare(fileId, state) {
    if (!isValidDriveId(fileId) || !cardShare.has(fileId) || !state) return;
    const share = { canShare: !!state.canShare, shared: (state.shared === true || state.shared === false) ? state.shared : null };
    cardShare.set(fileId, share);
    const btn = document.querySelector(`#dashboard-list [data-action="share"][data-file-id="${fileId}"]`);
    if (!btn) return;
    const card = btn.closest('.bg-white.rounded-2xl');
    const badge = card ? card.querySelector('.share-badge') : null;
    btn.classList.toggle('hidden', !share.canShare);
    if (badge) badge.classList.toggle('hidden', !share.canShare);
    const v = shareView(share);
    btn.setAttribute('data-tooltip', v.tooltip);
    const icon = btn.querySelector('i');
    if (icon) icon.className = `fa-solid ${v.btnIcon}`;
    const menuLabel = btn.querySelector('[data-menu-label]');
    if (menuLabel) menuLabel.textContent = v.tooltip;
    const label = btn.querySelector('[data-share-text]');
    if (label) label.textContent = v.btnText;
    if (badge) {
        badge.className = `${SHARE_BADGE_BASE} ${v.badgeClass}`;
        badge.innerHTML = `<i class="fa-solid ${v.badgeIcon}"></i>${v.badgeText}`;
    }
}

// 卡片上的按鈕 (下載、PDF、分享、移至垃圾桶)
async function onCardAction(action, el) {
    const fileId = el.getAttribute('data-file-id');
    const file = isValidDriveId(fileId) ? cardFiles.get(fileId) : null;
    if (!file) return;
    if (action === 'download') {
        downloadJsonFromDashboard(file.id, file.name);
    } else if (action === 'pdf') {
        exportPdfFromDashboard(file.id);
    } else if (action === 'share') {
        const shared = (cardShare.get(file.id) || shareStateFromMeta(file)).shared;
        await handleShareClick(el, file.id, shared, (fresh) => {
            // 行程頁如果開著同一個行程，也換成重新讀到的狀態
            voyaRender.updateShareInfo(file.id, fresh);
            updateCardShare(file.id, fresh);
        });
    } else if (action === 'trash') {
        if (!confirm('確定要將此行程移至垃圾桶嗎？可從 Google Drive 垃圾桶還原。')) return;
        try {
            await deleteItineraryFromDrive(file.id);
        } catch (err) {
            console.error('移至垃圾桶失敗:', err);
            showToast(voyaSafe.endSentence(`移至垃圾桶失敗：${err.message}`), 'error', 5000);
        }
    }
}

// 「匯入」與「新增行程」按鈕：沒登入時不顯示
export function updateDashboardButtons(loggedIn) {
    for (const id of ['dashboard-import-btn', 'dashboard-create-btn']) {
        const btn = document.getElementById(id);
        if (btn) btn.classList.toggle('hidden', !loggedIn);
    }
}

export async function renderDashboard() {
    const container = document.getElementById('dashboard-list');
    if (!container) return;

    // 只畫最後一次、而且登入狀態沒變的結果，舊帳號的清單不會出現在新帳號的畫面
    const mySeq = bumpDashboardSeq();
    const dashCtx = voyaSession.capture();
    const isStale = () => mySeq !== dashboardSeq || !voyaSession.isSameLogin(dashCtx);

    // 沒登入時沒有可以勾選的行程：批次列收起；登入後才顯示
    const batchBar = document.getElementById('dashboard-batch-bar');
    const loggedIn = voyaAuth.isLoggedIn();
    if (batchBar) batchBar.classList.toggle('hidden', !loggedIn);
    updateDashboardButtons(loggedIn);

    // 登入時沒勾雲端硬碟：不進行程庫，顯示「尚未授權」
    if (loggedIn && voyaAuth.isScopeMissing()) {
        container.innerHTML = SCOPE_MISSING_HTML;
        return;
    }

    if (!loggedIn) {
        container.innerHTML = `
            <div class="border-2 border-dashed border-slate-200 rounded-3xl p-5 md:p-10 text-center bg-white/50 col-span-full">
                <div class="w-14 h-14 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-4 text-xl">
                    <i class="fa-solid fa-cloud-arrow-up"></i>
                </div>
                ${loginBlockHtml(voyaSafe.escapeHtml(voyaAuth.loginMsg(LOGIN_TITLE)))}
            </div>
        `;
        dropSignedInControls(); // 卡片已經拿掉：勾選計數歸零、批次鍵停用、分享選單關掉
        return;
    }

    container.innerHTML = `
        <div class="col-span-full py-12 text-center text-slate-400">
            <i class="fa-solid fa-circle-notch fa-spin text-2xl mb-2 block text-brand"></i>
            <span class="text-xs font-medium">讀取 Google Drive 行程庫中...</span>
        </div>
    `;

    try {
        const files = await listItineraries();
        if (isStale()) return;

        if (files.length === 0) {
            container.innerHTML = privateNoticeHtml() + `
                <div class="border border-slate-200 rounded-2xl p-5 md:p-8 text-center bg-white col-span-full">
                    <div class="w-12 h-12 rounded-full icon-brand-soft flex items-center justify-center mx-auto mb-3 text-lg">
                        <i class="fa-solid fa-folder-open"></i>
                    </div>
                    <p class="text-xs text-slate-500 max-w-md mx-auto">您在 Google Drive 的 VoyaGen_Itineraries 資料夾中尚無行程。</p>
                </div>
            `;
            bindPrivateNotice(container);
            return;
        }

        // 只列出 ID 格式正確的檔案；檔名、ID 都來自 Drive，一律跳脫後才放進 HTML，
        // 按鈕的 data-action 與 data-file-id 由 actionAttrs 跳脫；點擊時用 data-file-id 對回這份清單 (不把檔名或 ID 拼進事件程式)
        const safeFiles = files.filter(file => isValidDriveId(file.id));
        cardFiles = new Map(safeFiles.map(file => [file.id, file]));
        cardShare = new Map(safeFiles.map(file => { const { canShare, shared } = shareStateFromMeta(file); return [file.id, { canShare, shared }]; }));
        const esc = voyaSafe.escapeHtml;

        container.innerHTML = privateNoticeHtml() + safeFiles.map(file => {
            const shareUrl = itineraryShareUrl(file.id);
            const share = shareStateFromMeta(file);
            // 分享狀態與按鈕：只有能改這個檔分享設定的人看得到
            const v = shareView(share);
            const shareBadge = !share.canShare ? '' : `<span class="${SHARE_BADGE_BASE} ${v.badgeClass}"><i class="fa-solid ${v.badgeIcon}"></i>${v.badgeText}</span>`;
            const shareBtn = !share.canShare ? '' : `
                        <button type="button"${voyaSafe.actionAttrs('share', { fileId: file.id })} class="btn-brand-soft w-full md:w-auto h-11 md:h-8 px-3 md:px-2.5 rounded-xl transition-all flex items-center justify-start md:justify-center gap-2.5 md:gap-1 text-xs font-bold shadow-sm" data-tooltip="${v.tooltip}">
                            <i class="fa-solid ${v.btnIcon}"></i><span data-menu-label class="md:hidden">${v.tooltip}</span><span data-share-text class="hidden md:inline">${v.btnText}</span>
                        </button>`;
            const modifiedDate = new Date(file.modifiedTime).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
            const displayName = esc(displayTitleOf(file));

            return `
                <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                    <div>
                        <div class="flex items-center justify-between gap-2 mb-2">
                            <div class="flex items-center gap-2.5 min-w-0">
                                <label class="flex items-center justify-center w-11 h-11 -m-3.5 md:w-auto md:h-auto md:m-0 cursor-pointer shrink-0"><input type="checkbox" class="dashboard-checkbox rounded border-slate-300 check-brand w-4 h-4 cursor-pointer" ${voyaSafe.actionAttrs('select-item', { fileId: file.id })}></label>
                                <h3 class="font-bold text-slate-800 text-base line-clamp-2 break-words" title="${displayName}">
                                    <a href="${esc(shareUrl)}" class="hover-brand transition-colors cursor-pointer">${displayName}</a>
                                </h3>
                            </div>
                        </div>
                        <p class="text-xs text-slate-400 mb-4 flex flex-wrap items-center gap-x-1 gap-y-1 md:pl-6">
                            <i class="fa-regular fa-clock"></i>
                            最後更新：${esc(modifiedDate)}
                            ${shareBadge}
                        </p>
                    </div>

                    <div class="relative flex items-center gap-2 md:justify-between md:flex-wrap md:gap-1.5 pt-3 border-t border-slate-100">
                        <a href="${esc(shareUrl)}" class="flex-grow btn-brand-soft text-xs font-extrabold px-2.5 py-2 rounded-xl text-center transition-all flex items-center justify-center gap-1.5 shadow-sm h-11 md:h-8">
                            <i class="fa-solid fa-folder-open text-xs"></i>
                            <span>開啟行程</span>
                        </a>
                        <button type="button" data-action="toggle-menu" aria-label="更多" aria-expanded="false" aria-haspopup="true" class="md:hidden w-11 h-11 shrink-0 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center shadow-sm">
                            <i class="fa-solid fa-ellipsis"></i>
                        </button>
                        <div class="card-menu hidden md:contents absolute right-0 bottom-full mb-2 z-20 w-52 flex-col gap-1 p-1.5 bg-white border border-slate-200 rounded-xl shadow-lg">
                            <button type="button"${voyaSafe.actionAttrs('download', { fileId: file.id })} class="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 w-full md:w-8 h-11 md:h-8 px-3 md:px-0 rounded-xl transition-all flex items-center justify-start md:justify-center gap-2.5 text-xs shadow-sm animate-fade-in" data-tooltip="下載 YAML">
                                <i class="fa-solid fa-file-code"></i><span class="font-bold md:hidden">下載 YAML</span>
                            </button>
                            <button type="button"${voyaSafe.actionAttrs('pdf', { fileId: file.id })} class="bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 w-full md:w-8 h-11 md:h-8 px-3 md:px-0 rounded-xl transition-all flex items-center justify-start md:justify-center gap-2.5 text-xs shadow-sm animate-fade-in" data-tooltip="匯出 PDF">
                                <i class="fa-solid fa-file-pdf"></i><span class="font-bold md:hidden">匯出 PDF</span>
                            </button>
                            ${shareBtn}
                            <button type="button"${voyaSafe.actionAttrs('trash', { fileId: file.id })} class="bg-slate-50 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200/80 w-full md:w-8 h-11 md:h-8 px-3 md:px-0 rounded-xl transition-all flex items-center justify-start md:justify-center gap-2.5 text-xs shadow-sm" data-tooltip="移至垃圾桶">
                                <i class="fa-solid fa-trash-can"></i><span class="font-bold md:hidden">移至垃圾桶</span>
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        bindPrivateNotice(container);
        // 初始化批次列狀態
        onCheckboxChange();

    } catch (err) {
        if (isStale()) return;
        console.error('載入儀表板失敗:', err);
        if (err.scopeMissing) {
            container.innerHTML = SCOPE_MISSING_HTML;
            return;
        }
        // 只有 401 才是真的過期；403 是其他原因 (例如限流)，照原因顯示
        const isAuthError = err.message.includes('401');
        container.innerHTML = `
            <div class="border-2 border-dashed ${isAuthError ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200 bg-white'} rounded-2xl p-5 md:p-8 text-center col-span-full">
                <div class="w-12 h-12 rounded-full ${isAuthError ? 'bg-rose-100 text-rose-600' : 'bg-slate-100 text-slate-500'} flex items-center justify-center mx-auto mb-3 text-lg">
                    <i class="fa-solid ${isAuthError ? 'fa-lock' : 'fa-circle-exclamation'}"></i>
                </div>
                <h3 class="font-bold text-slate-800 text-base mb-1">${isAuthError ? 'Google Drive 授權已過期或失效' : '讀取雲端資料夾失敗'}</h3>
                <p class="text-xs text-slate-500 max-w-md mx-auto mb-2">${isAuthError ? '請點擊下方按鈕重新完成 Google 帳號授權連線。' : voyaSafe.escapeHtml(err.message)}</p>
                <div class="mb-4">${CONSENT_NOTICE_HTML}</div>
                <button data-action="auth-login" class="btn-brand text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-sm">
                    <svg class="w-5 h-5 inline-block mr-1.5 align-middle rounded-full bg-white p-0.5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>
                    重新連結 Google 帳號
                </button>
            </div>
        `;
    }
}

/**
 * 批次勾選與動作控制
 */
export function onCheckboxChange() {
    const checkboxes = Array.from(document.querySelectorAll('.dashboard-checkbox'));
    const checkedCount = checkboxes.filter(cb => cb.checked).length;
    const countLabel = document.getElementById('selected-count-label');
    const selectAllCb = document.getElementById('select-all-checkbox');
    
    const btns = [
        document.getElementById('batch-download-btn'),
        document.getElementById('batch-export-btn'),
        document.getElementById('batch-delete-btn')
    ];

    if (checkedCount > 0) {
        if (countLabel) {
            countLabel.innerText = `已選擇 ${checkedCount} 個行程`;
            countLabel.classList.remove('text-slate-500');
            countLabel.classList.add('text-slate-800');
        }
        btns.forEach(btn => {
            if (btn) {
                btn.removeAttribute('disabled');
                btn.classList.remove('opacity-50', 'pointer-events-none', 'cursor-not-allowed');
            }
        });
    } else {
        if (countLabel) {
            countLabel.innerText = `請勾選行程進行批次操作`;
            countLabel.classList.remove('text-slate-800');
            countLabel.classList.add('text-slate-500');
        }
        btns.forEach(btn => {
            if (btn) {
                btn.setAttribute('disabled', 'true');
                btn.classList.add('opacity-50', 'pointer-events-none', 'cursor-not-allowed');
            }
        });
    }

    if (selectAllCb) {
        selectAllCb.checked = (checkboxes.length > 0 && checkedCount === checkboxes.length);
    }
}

export function toggleSelectAll(isChecked) {
    const checkboxes = document.querySelectorAll('.dashboard-checkbox');
    checkboxes.forEach(cb => {
        cb.checked = isChecked;
    });
    onCheckboxChange();
}

export async function deleteSelectedItineraries() {
    const checkedBoxes = Array.from(document.querySelectorAll('.dashboard-checkbox:checked'));
    if (checkedBoxes.length === 0) return;

    if (!confirm(`確定要將選取的 ${checkedBoxes.length} 個行程移至垃圾桶嗎？`)) return;

    const ctx = voyaSession.capture();
    const token = ctx.login;
    if (!token) return;

    showToast(`正在將 ${checkedBoxes.length} 個行程移至垃圾桶...`, 'info', 5000);

    // 逐筆檢查回應，分開計算成功與失敗的筆數
    let trashedCount = 0;
    let failedCount = 0;
    for (const cb of checkedBoxes) {
        const fileId = cb.getAttribute('data-file-id');
        try {
            assertSameLogin(ctx); // 途中換了登入狀態：剩下的不處理，算成沒成功

            await trashDriveFile(fileId, token);
            trashedCount++;
        } catch (err) {
            failedCount++;
            console.warn(`移至垃圾桶失敗 ${fileId}:`, err);
        }
    }

    // 固定顯示兩個數字；沒成功的可能是失敗，也可能是伺服器已處理但沒回應，所以請使用者重新整理確認
    const summary = `移至垃圾桶：成功 ${trashedCount} 個，沒成功 ${failedCount} 個。`;
    if (failedCount === 0) {
        showToast(`🎉 ${summary}可從 Google Drive 垃圾桶還原。`, 'success', 5000);
    } else {
        showToast(`${summary}請重新整理行程庫確認。`, 'error', 8000);
    }
    await renderDashboard();
}

// 觸發瀏覽器下載一份 YAML (副檔名和內容一致)
function triggerYamlDownload(data, name) {
    const yamlStr = voyaYaml.dumpYaml(data);
    const blob = new Blob([yamlStr], { type: 'text/yaml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const cleanName = String(name || 'itinerary').replace(/\.(json|yaml|yml)$/i, '').replace(/[/\\?%*:|"<>]/g, '_') || 'itinerary';
    a.download = `${cleanName}.yaml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// 取得勾選卡片上的行程名稱 (顯示用的檔名，已去掉副檔名)
function getCardName(cb, fallback) {
    const card = cb.closest('.bg-white');
    const titleEl = card ? card.querySelector('h3') : null;
    return (titleEl && titleEl.textContent.trim()) || fallback;
}

// 下載單個行程檔案至本地 (匯出 YAML)
async function downloadJsonFromDashboard(fileId, fileName) {
    const toast = showToast('正在下載行程 YAML 檔案...', 'info', 0);
    try {
        const data = await fetchItineraryFromDrive(fileId);
        triggerYamlDownload(data, fileName);
        toast.remove();
        showToast('🎉 已下載行程檔', 'success');
    } catch (err) {
        toast.remove();
        console.error(err);
        showToast(voyaSafe.endSentence(`下載失敗：${err.message}`), 'error');
    }
}

// 匯出單個 PDF
async function exportPdfFromDashboard(fileId) {
    const toast = showToast('正在下載行程內容以準備列印...', 'info', 0);
    try {
        const data = await fetchItineraryFromDrive(fileId);
        toast.remove();
        await exportItineraryToPdf(data);
    } catch (err) {
        toast.remove();
        console.error(err);
        showToast(voyaSafe.endSentence(`PDF 匯出失敗：${err.message}`), 'error');
    }
}

// 批次下載所選行程 (YAML)
export async function downloadSelectedJson() {
    const checkboxes = Array.from(document.querySelectorAll('.dashboard-checkbox:checked'));
    if (checkboxes.length === 0) return;

    const total = checkboxes.length;
    const progressToast = showToast(`正在準備批次下載 ${total} 個行程...`, 'info', 0);

    let successCount = 0;
    for (let i = 0; i < total; i++) {
        const cb = checkboxes[i];
        const fileId = cb.getAttribute('data-file-id');
        const name = getCardName(cb, `itinerary-${i + 1}`);

        if (progressToast) {
            progressToast.querySelector('span').innerText = `[${i + 1}/${total}] 下載中：${name}...`;
        }

        try {
            const data = await fetchItineraryFromDrive(fileId);
            triggerYamlDownload(data, name);
            successCount++;
            await new Promise(r => setTimeout(r, 300));
        } catch (err) {
            console.error(`下載 ${name} 失敗:`, err);
            showToast(voyaSafe.endSentence(`下載 ${name} 失敗：${err.message}`), 'error', 4000);
        }
    }

    if (progressToast) progressToast.remove();
    showToast(`批次下載：成功 ${successCount} 個，沒成功 ${total - successCount} 個。`, successCount === total ? 'success' : 'error');
}

// 批次匯出所選 PDF (每個行程彈出獨立 PDF 視窗)
export async function exportSelectedPdf() {
    const checkboxes = Array.from(document.querySelectorAll('.dashboard-checkbox:checked'));
    if (checkboxes.length === 0) return;

    const total = checkboxes.length;
    const progressToast = showToast(`正在準備批次匯出 ${total} 個行程 PDF...`, 'info', 0);

    const itineraries = [];
    
    // 1. 批次下載所有檔案的內容
    for (let i = 0; i < total; i++) {
        const cb = checkboxes[i];
        const fileId = cb.getAttribute('data-file-id');
        const rawName = getCardName(cb, `itinerary-${i + 1}`);

        if (progressToast) {
            progressToast.querySelector('span').innerText = `[${i + 1}/${total}] 載入行程資料：${rawName}...`;
        }

        try {
            itineraries.push(await fetchItineraryFromDrive(fileId));
        } catch (err) {
            console.error(`載入 ${rawName} 失敗:`, err);
            showToast(voyaSafe.endSentence(`載入 ${rawName} 失敗：${err.message}`), 'error', 4000);
        }
    }
    if (progressToast) progressToast.remove();

    if (itineraries.length === 0) {
        showToast('沒有成功載入任何行程，無法列印。', 'error');
        return;
    }

    // 2. 呼叫核心列印 (每個行程獨立彈出)
    await exportItineraryToPdf(itineraries);
}

// 手機版卡片的「更多」選單：點「更多」開關，點外面或按 Esc 關閉 (電腦版選單項目直接攤開，不受影響)
function closeCardMenus(except) {
    document.querySelectorAll('#dashboard-list .card-menu.flex').forEach(menu => {
        if (menu === except) return;
        menu.classList.remove('flex');
        menu.classList.add('hidden');
        const btn = menu.parentElement.querySelector('[data-action="toggle-menu"]');
        if (btn) btn.setAttribute('aria-expanded', 'false');
    });
}
function toggleCardMenu(btn) {
    const menu = btn.parentElement.querySelector('.card-menu');
    if (!menu) return;
    const open = !menu.classList.contains('flex');
    closeCardMenus(open ? menu : null);
    menu.classList.toggle('flex', open);
    menu.classList.toggle('hidden', !open);
    btn.setAttribute('aria-expanded', String(open));
}
if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', (e) => {
        if (!(e.target.closest && e.target.closest('[data-action="toggle-menu"]'))) closeCardMenus(null);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCardMenus(null); });
}

// 行程庫畫面的按鈕：index.html 的批次列、卡片勾選與卡片按鈕
// BEGIN actions
bindActions(document, {
    click: {
        'batch-download': () => downloadSelectedJson(),
        'batch-export': () => exportSelectedPdf(),
        'batch-delete': () => deleteSelectedItineraries(),
        'toggle-menu': (el) => toggleCardMenu(el),
        'share': (el) => onCardAction('share', el),
        'download': (el) => onCardAction('download', el),
        'pdf': (el) => onCardAction('pdf', el),
        'trash': (el) => onCardAction('trash', el),
    },
    change: {
        'select-all': (el) => toggleSelectAll(el.checked),
        'select-item': () => onCheckboxChange(),
    },
});
// END actions

// 服務層 (services/drive.js) 要重畫行程庫、更新勾選計數時，透過 ui-hooks 呼叫這裡
registerUiHooks({ renderDashboard, onCheckboxChange });
