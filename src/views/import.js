/**
 * 匯入視窗：從本機選 YAML／JSON 行程檔。原本在 src/drive.js。
 */
import { voyaSession } from '../services/store.js';
import { voyaAuth } from '../services/auth.js';
import { showToast } from '../ui/toast.js';
import { LOGIN_CHANGED_MSG, saveItineraryToDrive } from '../services/drive.js';
import { voyaYaml } from '../data/yaml.js';
import { endSentence, validateItineraryData } from '../data/validate.js';
import { renderDashboard } from './library.js';
import { bindActions } from '../ui/actions.js';

// 6. 選擇並批次上傳多個本地 YAML / JSON 檔案至 Google Drive
export async function uploadLocalJsonFile(fileInput) {
    if (!fileInput.files || fileInput.files.length === 0) return;
    const files = Array.from(fileInput.files);
    const total = files.length;
    let successCount = 0;

    const ctx = voyaSession.capture();
    // 開始前登入就已經到期：整批不做，只提示一次 (沒登入過的人照舊逐檔顯示原本的句子)
    if (!ctx.login && voyaAuth.isLoginExpired()) {
        voyaAuth.toastLoginNeeded(voyaAuth.EXPIRED_MSG, 'error', 6000);
        fileInput.value = '';
        return;
    }

    const progressToast = showToast(`正在準備上傳 ${total} 個行程...`, 'info', 0);

    for (let i = 0; i < total; i++) {
        // 匯入途中換了登入狀態：剩下的檔案不上傳到新帳號
        if (!voyaSession.isSameLogin(ctx)) {
            voyaAuth.toastLoginNeeded(LOGIN_CHANGED_MSG, 'error', 6000);
            break;
        }
        const file = files[i];
        const fileName = (file.name.endsWith('.yaml') || file.name.endsWith('.yml') || file.name.endsWith('.json')) 
            ? file.name 
            : `${file.name}.yaml`;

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
            const data = voyaYaml.parseYamlOrJson(text);
            const invalidMsg = validateItineraryData(data);
            if (invalidMsg) throw new Error(invalidMsg);
            await saveItineraryToDrive(fileName, data);
            successCount++;
        } catch (err) {
            console.error(`上傳 ${fileName} 失敗:`, err);
            showToast(endSentence(`無法匯入 ${fileName}：${err.message}`), 'error', 4000);
        }
    }

    if (progressToast) progressToast.remove();

    if (successCount > 0) {
        showToast(`🎉 成功完成 ${successCount}/${total} 個行程上傳！`, 'success', 3500);
        await renderDashboard();
    }

    fileInput.value = ''; // 清空 input 方便重複選擇
}

// 匯入按鈕：「匯入」按鈕代按隱藏的檔案欄位，選好檔案後上傳
// BEGIN actions
bindActions(document, {
    click: {
        'import-pick-file': () => document.getElementById('local-file-input').click(),
    },
    change: {
        'import-files': (el) => uploadLocalJsonFile(el),
    },
});
// END actions
