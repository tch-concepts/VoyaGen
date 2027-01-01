import { renderDashboard } from './views/library.js';
import { applyTheme } from './ui/theme.js';
import { init as initItineraryView } from './views/trip/trip.js';
import { bindActions } from './ui/actions.js';
import { confirmLeaveIfUnsaved } from './services/saver.js';

/**
 * VoyaGen SPA 輕量前端路由器 (Router)
 * 管理 About, Dashboard, Generator, Viewer 視圖切換
 */

const routes = {
    'about': 'view-about',
    'dashboard': 'view-dashboard',
    'viewer': 'view-viewer'
};

// 舊的 #generator 路由 (AI 規劃頁) 已經沒有了：導向行程庫
const ROUTE_ALIASES = { generator: 'dashboard' };

let currentRoute = null;

export function navigateTo(routeName) {
    routeName = ROUTE_ALIASES[routeName] || routeName;
    const targetRoute = routes[routeName] ? routeName : 'about';

    // 離開行程頁時還有修改沒存好：先詢問；取消就留在行程頁 (網址已經換了的話換回來)
    if (currentRoute === 'viewer' && targetRoute !== 'viewer' && !confirmLeaveIfUnsaved()) {
        if (window.location.hash !== '#viewer') window.location.hash = 'viewer';
        return;
    }
    currentRoute = targetRoute;
    
    // 更新 URL Hash (若非預設或有 data 參數時適度處理)
    if (window.location.hash !== `#${targetRoute}`) {
        window.location.hash = targetRoute;
    }

    // 切換視圖容器顯示
    Object.keys(routes).forEach(r => {
        const elementId = routes[r];
        const viewEl = document.getElementById(elementId);
        if (viewEl) {
            if (r === targetRoute) {
                viewEl.classList.remove('hidden');
            } else {
                viewEl.classList.add('hidden');
            }
        }
    });

    // 更新網頁標題
    if (targetRoute === 'dashboard') {
        document.title = "VoyaGen - 我的行程庫";
    } else if (targetRoute === 'about') {
        document.title = "VoyaGen";
    }

    // 若非行程檢視頁，重置主題
    if (targetRoute !== 'viewer') {
        applyTheme({
            accent_primary: '#0284c7',
            accent_gradient_from: '#0284c7',
            accent_gradient_to: '#06b6d4',
            banner_image: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=2000&q=80',
            banner_position: 'center',
            banner_overlay: 'rgba(15, 23, 42, 0.45)',
            theme_card_border: 'rgba(241, 245, 249, 0.9)'
        });
    }

    // 若切換至 dashboard，觸發 Dashboard 讀取
    if (targetRoute === 'dashboard') {
        renderDashboard();
    }

    // 若切換至 viewer，觸發 行程載入
    if (targetRoute === 'viewer') {
        initItineraryView();
    }

    // 更新導覽列 Active 狀態
    document.querySelectorAll('.nav-link').forEach(link => {
        if (link.getAttribute('data-route') === targetRoute) {
            link.classList.add('text-indigo-600', 'bg-indigo-50/80', 'font-bold');
            link.classList.remove('text-slate-600', 'hover:bg-slate-100/80');
        } else {
            link.classList.remove('text-indigo-600', 'bg-indigo-50/80', 'font-bold');
            link.classList.add('text-slate-600', 'hover:bg-slate-100/80');
        }
    });
}

function handleHashChange() {
    const rawHash = window.location.hash.replace('#', '').trim();
    const cleanRoute = ROUTE_ALIASES[rawHash.split('?')[0]] || rawHash.split('?')[0];
    const urlParams = new URLSearchParams(window.location.search);

    if (cleanRoute && routes[cleanRoute]) {
        navigateTo(cleanRoute);
    } else if (urlParams.has('data')) {
        navigateTo('viewer');
    } else {
        navigateTo('about');
    }
}

// 導覽按鈕 (data-target 是路由名稱，navigateTo 對不認得的名稱回到 about)
// BEGIN actions
bindActions(document, {
    click: {
        'navigate': (el) => { const target = el.getAttribute('data-target'); if (/^[a-z]{1,20}$/.test(target || '')) navigateTo(target); },
    },
});
// END actions

// 初始化路由器
export function initRouter() {
    window.addEventListener('hashchange', handleHashChange);
    handleHashChange();
}

