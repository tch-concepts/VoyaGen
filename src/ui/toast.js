import { registerUiHooks } from '../services/ui-hooks.js';
/**
 * 提示訊息。原本在 src/drive.js。
 */

// 顯示非阻塞式 Toast 提示與進度 Notify
export function showToast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toast-container');
    if (!container) return null;

    const toast = document.createElement('div');
    const bgClass = type === 'success' ? 'bg-slate-900 text-emerald-400 border-emerald-500/30'
        : type === 'error' ? 'bg-rose-900 text-rose-200 border-rose-500/30'
        : 'bg-slate-900 text-indigo-300 border-indigo-500/30';
    const icon = type === 'success' ? 'fa-circle-check text-emerald-400'
        : type === 'error' ? 'fa-circle-exclamation text-rose-400'
        : 'fa-circle-info text-indigo-400';

    toast.className = `${bgClass} border px-4 py-3 rounded-xl shadow-xl backdrop-blur-md flex items-center gap-3 text-sm font-bold animate-fade-in transition-all z-50`;
    // 訊息可能含行程檔、Drive 或 AI 回傳的文字，不能當 HTML。
    // 保留 <span>：上傳和批次匯出會用 progressToast.querySelector('span') 更新進度文字。
    const iconEl = document.createElement('i');
    iconEl.className = `fa-solid ${icon}`;
    const textEl = document.createElement('span');
    textEl.textContent = String(message);
    toast.appendChild(iconEl);
    toast.appendChild(textEl);

    container.appendChild(toast);

    if (duration > 0) {
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, duration);
    }
    return toast;
}

// 服務層 (services) 要顯示提示時，透過 ui-hooks 呼叫這裡
registerUiHooks({ showToast });
