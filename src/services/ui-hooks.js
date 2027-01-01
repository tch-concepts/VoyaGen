/**
 * 服務層 (services) 呼叫畫面的出口。服務層不能匯入畫面 (ui、views)，所以畫面模組載入時把自己的函式登記在這裡，
 * 服務層呼叫這裡的轉接函式。還沒登記 (例如單元測試沒有載入畫面) 時，轉接函式什麼都不做。
 */
const hooks = {};

export function registerUiHooks(next) {
    Object.assign(hooks, next);
}

// 顯示提示 (ui/toast.js 登記)；回傳提示元素，沒登記回傳 null
export function hookToast(...args) {
    return typeof hooks.showToast === 'function' ? hooks.showToast(...args) : null;
}

// 更新右上角帳號選單 (ui/account-menu.js 登記)
export function hookAuthUi() {
    if (typeof hooks.updateAuthUI === 'function') hooks.updateAuthUI();
}

// 行程頁的操作 (views/trip/trip.js 的 voyaRender 登記)：名稱 -> 呼叫；沒登記時回傳 undefined
export const hookViewer = new Proxy({}, {
    get: (_, name) => (...args) => {
        const viewer = hooks.viewer;
        return viewer && typeof viewer[name] === 'function' ? viewer[name](...args) : undefined;
    }
});

// 行程庫畫面 (views/library.js 登記)
export const hookDashboard = {
    render: async () => { if (typeof hooks.renderDashboard === 'function') await hooks.renderDashboard(); },
    onCheckboxChange: () => { if (typeof hooks.onCheckboxChange === 'function') hooks.onCheckboxChange(); }
};