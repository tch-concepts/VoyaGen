/**
 * 主題顏色資料與顏色計算 (純資料，不碰畫面)。原本在 src/render.js。
 */

// 顏色轉換輔助函式 (HEX 轉 RGBA)
export function hexToRgba(hex, alpha = 1) {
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
export function darkenHex(hex, factor = 0.3) {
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
export function lightenHex(hex) {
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
export const DESIGNER_PALETTES = {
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
