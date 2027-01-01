/**
 * 匯入視窗：貼上 AI 回覆的內容，或上傳本機的 YAML／JSON 行程檔。一律建立新檔。原本在 src/drive.js。
 */
import { voyaSession } from '../services/store.js';
import { voyaAuth } from '../services/auth.js';
import { showToast } from '../ui/toast.js';
import { LOGIN_CHANGED_MSG, voyaDrive } from '../services/drive.js';
import { endSentence } from '../data/validate.js';
import { parseImport } from '../data/import-text.js';
import { AI_PROMPT } from '../data/ai-prompt.js';
import { renderDashboard } from './library.js';
import { createItineraryAndOpen } from './create.js';
import { bindActions } from '../ui/actions.js';

const $ = (id) => document.getElementById(id);

// 目前選好的檔案 (存在隱藏的檔案欄位裡)：按鈕後面顯示檔名 (多個用「、」分開) 與 ✕；有檔案時文字框停用
export function refreshImportFiles() {
    const input = $('local-file-input');
    const files = (input && input.files) ? Array.from(input.files) : [];
    const has = files.length > 0;
    const names = $('modal-import-file-names');
    if (names) { names.textContent = files.map(f => f.name).join('、'); names.classList.toggle('hidden', !has); }
    const clear = $('btn-import-clear-file');
    if (clear) { clear.classList.toggle('hidden', !has); clear.classList.toggle('flex', has); }
    const text = $('modal-import-text');
    if (text) text.disabled = has;
}

export function clearImportFiles() {
    const input = $('local-file-input');
    if (input) input.value = '';
    refreshImportFiles();
}

export function openImportModal() {
    const text = $('modal-import-text');
    if (text) text.value = '';
    clearImportFiles();
    setBusy(false);
    const modal = $('import-modal');
    if (modal) modal.classList.remove('hidden');
}

export function closeImportModal() {
    const modal = $('import-modal');
    if (modal) modal.classList.add('hidden');
}

let busy = false;
function setBusy(value) {
    busy = value;
    const btn = $('btn-import-submit');
    if (!btn) return;
    btn.disabled = value;
    btn.textContent = value ? '儲存中' : '建立';
}

// 複製「給 AI 的說明」全文；瀏覽器不讓寫剪貼簿時，改用隱藏的文字框複製
export async function copyAiPrompt() {
    let ok = false;
    try {
        await navigator.clipboard.writeText(AI_PROMPT);
        ok = true;
    } catch (e) {
        try {
            const area = document.createElement('textarea');
            area.value = AI_PROMPT;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            ok = document.execCommand('copy');
            document.body.removeChild(area);
        } catch (e2) {
            ok = false;
        }
    }
    if (ok) showToast('已複製', 'success', 3000);
    else { console.warn('無法寫入剪貼簿'); showToast('無法複製，請再試一次。', 'error', 5000); }
    return ok;
}

// 按「建立」：有選檔案就用檔案 (多檔各建一個)，沒有就用文字框
export async function submitImport() {
    if (busy) return;
    const input = $('local-file-input');
    if (input && input.files && input.files.length > 0) await uploadLocalJsonFile(input);
    else await submitPastedText();
}

// 按「建立」：貼上的文字 -> 找出 YAML、檢查 -> 建立新檔並打開。不過就顯示「內容格式不正確：…」，視窗不關
export async function submitPastedText() {
    if (busy) return;
    const text = $('modal-import-text');
    const result = parseImport(text ? text.value : '');
    if (result.error) {
        showToast(result.error, 'error', 6000);
        return;
    }
    setBusy(true);
    try {
        const opened = await createItineraryAndOpen(result.data);
        if (opened) closeImportModal();
    } catch (err) {
        console.error('匯入失敗:', err);
        showToast(endSentence(err.message), 'error', 6000);
    } finally {
        setBusy(false);
    }
}

// 選擇並上傳本地 YAML / JSON 檔案：每個檔都走同一套檢查 (parseImport) 與建立新檔。
// 只選一個檔：建立後直接打開 (和貼上相同)；選多個檔：全部建立後回到行程庫
export async function uploadLocalJsonFile(fileInput) {
    if (!fileInput.files || fileInput.files.length === 0) return;
    const files = Array.from(fileInput.files);
    const total = files.length;
    let successCount = 0;
    closeImportModal();

    const ctx = voyaSession.capture();
    // 開始前登入就已經到期：整批不做，只提示一次 (沒登入過的人照舊逐檔顯示原本的句子)
    if (!ctx.login && voyaAuth.isLoginExpired()) {
        voyaAuth.toastLoginNeeded(voyaAuth.EXPIRED_MSG, 'error', 6000);
        fileInput.value = '';
        return;
    }

    const progressToast = showToast(`正在準備上傳 ${total} 個行程...`, 'info', 0);
    let openedSingle = false;

    for (let i = 0; i < total; i++) {
        // 匯入途中換了登入狀態：剩下的檔案不上傳到新帳號
        if (!voyaSession.isSameLogin(ctx)) {
            voyaAuth.toastLoginNeeded(LOGIN_CHANGED_MSG, 'error', 6000);
            break;
        }
        const file = files[i];
        const fileName = file.name;

        if (progressToast) {
            progressToast.querySelector('span').innerText = `[${i + 1}/${total}] 上傳中：${fileName}...`;
        }

        try {
            const text = await file.text();
            // 讀檔期間換了登入狀態：這個檔和剩下的都不存
            if (!voyaSession.isSameLogin(ctx)) {
                voyaAuth.toastLoginNeeded(LOGIN_CHANGED_MSG, 'error', 6000);
                break;
            }
            const result = parseImport(text);
            if (result.error) throw new Error(result.error);
            if (total === 1) {
                openedSingle = await createItineraryAndOpen(result.data);
            } else {
                await voyaDrive.saveItineraryToDrive(result.data);
            }
            successCount++;
        } catch (err) {
            console.error(`上傳 ${fileName} 失敗:`, err);
            showToast(endSentence(`無法匯入 ${fileName}：${err.message}`), 'error', 4000);
        }
    }

    if (progressToast) progressToast.remove();

    if (successCount > 0 && !openedSingle) {
        showToast(`🎉 已上傳 ${successCount}/${total} 個行程`, 'success', 3500);
        await renderDashboard();
    }

    fileInput.value = ''; // 清空 input 方便重複選擇
    refreshImportFiles();
}

// 匯入視窗的按鈕 (「上傳檔案」代按隱藏的檔案欄位，選好檔案後只顯示檔名，按「建立」才上傳)
// BEGIN actions
bindActions(document, {
    click: {
        'open-import-modal': () => openImportModal(),
        'close-import-modal': () => closeImportModal(),
        'save-import-modal': () => submitImport(),
        'import-clear-file': () => clearImportFiles(),
        'copy-ai-prompt': () => copyAiPrompt(),
        'import-pick-file': () => document.getElementById('local-file-input').click(),
    },
    change: {
        'import-files': () => refreshImportFiles(),
    },
});
// END actions
