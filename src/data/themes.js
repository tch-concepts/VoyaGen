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

// 下拉選單旁色塊用的代表色 (與主題名稱對得上的明亮色；accent_primary 太深，小色塊看起來都像黑色)
export const THEME_SWATCH = { forest: '#22c55e', island: '#06b6d4', city: '#8b5cf6', heritage: '#f59e0b', food: '#f43f5e', classic: '#64748b' };

// 主題調色盤資料庫
// 六種主題（選單來源）；顯示名稱見 THEME_LABELS
export const THEME_PALETTES = {
    forest: {
        primary_dark: '#0a1f16', primary_mid: '#14532d', accent_primary: '#15803d', accent_light: '#86efac',
        accent_bg: '#f0fdf4', accent_shadow: 'rgba(21, 128, 61, 0.35)', timeline_border: '#bbf7d0',
        btn_gradient_from: '#14532d', btn_gradient_to: '#15803d', btn_border: '#14532d', btn_shadow: 'rgba(21, 128, 61, 0.25)',
        milestone_bg_from: '#f0fdf4', milestone_bg_to: '#dcfce7', milestone_border: '#bbf7d0', milestone_shadow: 'rgba(21, 128, 61, 0.08)',
        flight_text: '#166534', map_hover: '#14532d', subtitle_text: '#bbf7d0', date_text: '#166534',
        hero_gradient_from: '#0a1f16', hero_gradient_via: '#14532d', hero_gradient_to: '#0f2a1d'
    },
    island: {
        primary_dark: '#06283d', primary_mid: '#0c4a6e', accent_primary: '#0e7490', accent_light: '#67e8f9',
        accent_bg: '#ecfeff', accent_shadow: 'rgba(14, 116, 144, 0.35)', timeline_border: '#a5f3fc',
        btn_gradient_from: '#0c4a6e', btn_gradient_to: '#0e7490', btn_border: '#0c4a6e', btn_shadow: 'rgba(14, 116, 144, 0.25)',
        milestone_bg_from: '#ecfeff', milestone_bg_to: '#cffafe', milestone_border: '#a5f3fc', milestone_shadow: 'rgba(14, 116, 144, 0.08)',
        flight_text: '#155e75', map_hover: '#164e63', subtitle_text: '#a5f3fc', date_text: '#155e75',
        hero_gradient_from: '#06283d', hero_gradient_via: '#0c4a6e', hero_gradient_to: '#0e3a4a'
    },
    // 都市：深夜紫（現代、繁華、高級；彩度刻意壓低。2026-12-19 擁有者選定）
    city: {
        primary_dark: '#110c1f', primary_mid: '#3a2266', accent_primary: '#6a4a9c', accent_light: '#c4b2e3',
        accent_bg: '#f8f5fc', accent_shadow: 'rgba(106, 74, 156, 0.35)', timeline_border: '#e3d8f3',
        btn_gradient_from: '#3a2266', btn_gradient_to: '#6a4a9c', btn_border: '#3a2266', btn_shadow: 'rgba(106, 74, 156, 0.25)',
        milestone_bg_from: '#f8f5fc', milestone_bg_to: '#f0eaf8', milestone_border: '#e3d8f3', milestone_shadow: 'rgba(106, 74, 156, 0.08)',
        flight_text: '#553a80', map_hover: '#452f68', subtitle_text: '#e3d8f3', date_text: '#553a80',
        hero_gradient_from: '#110c1f', hero_gradient_via: '#3a2266', hero_gradient_to: '#18122b'
    },
    // 古都：漆金（金箔、漆器；古典、沉靜。2026-12-19 擁有者選定。色相往紅偏，避免深黃看起來像橄欖色）
    heritage: {
        primary_dark: '#120a04', primary_mid: '#5a3410', accent_primary: '#9a5b0b', accent_light: '#f6d98f',
        accent_bg: '#fdf8ef', accent_shadow: 'rgba(154, 91, 11, 0.35)', timeline_border: '#f3dfb4',
        btn_gradient_from: '#5a3410', btn_gradient_to: '#9a5b0b', btn_border: '#5a3410', btn_shadow: 'rgba(154, 91, 11, 0.25)',
        milestone_bg_from: '#fdf8ef', milestone_bg_to: '#faefd9', milestone_border: '#f3dfb4', milestone_shadow: 'rgba(154, 91, 11, 0.08)',
        flight_text: '#7c4708', map_hover: '#5a3410', subtitle_text: '#f6d98f', date_text: '#7c4708',
        hero_gradient_from: '#120a04', hero_gradient_via: '#5a3410', hero_gradient_to: '#1a1008'
    },
    // 美食：波爾多酒紅（法式餐廳、精緻西點。2026-12-19 擁有者選定，提高彩度）
    food: {
        primary_dark: '#1c0710', primary_mid: '#5f0f2e', accent_primary: '#9f1239', accent_light: '#fda4b8',
        accent_bg: '#fff1f4', accent_shadow: 'rgba(159, 18, 57, 0.35)', timeline_border: '#fbd3de',
        btn_gradient_from: '#5f0f2e', btn_gradient_to: '#9f1239', btn_border: '#5f0f2e', btn_shadow: 'rgba(159, 18, 57, 0.25)',
        milestone_bg_from: '#fff1f4', milestone_bg_to: '#ffe4ea', milestone_border: '#fbd3de', milestone_shadow: 'rgba(159, 18, 57, 0.08)',
        flight_text: '#881337', map_hover: '#6b0f2c', subtitle_text: '#fbd3de', date_text: '#881337',
        hero_gradient_from: '#1c0710', hero_gradient_via: '#5f0f2e', hero_gradient_to: '#250a16'
    },
    classic: {
        primary_dark: '#0b1120', primary_mid: '#1e293b', accent_primary: '#334155', accent_light: '#94a3b8',
        accent_bg: '#f8fafc', accent_shadow: 'rgba(51, 65, 85, 0.35)', timeline_border: '#cbd5e1',
        btn_gradient_from: '#1e293b', btn_gradient_to: '#334155', btn_border: '#1e293b', btn_shadow: 'rgba(51, 65, 85, 0.25)',
        milestone_bg_from: '#f8fafc', milestone_bg_to: '#f1f5f9', milestone_border: '#cbd5e1', milestone_shadow: 'rgba(51, 65, 85, 0.08)',
        flight_text: '#334155', map_hover: '#1e293b', subtitle_text: '#cbd5e1', date_text: '#334155',
        hero_gradient_from: '#0b1120', hero_gradient_via: '#1e293b', hero_gradient_to: '#111827'
    }
};

export const THEME_LABELS = {
    forest: '山林',
    island: '海島',
    city: '都市',
    heritage: '古都',
    food: '美食',
    classic: '經典'
};

// 舊色名別名（不出現在選單，讓舊行程維持相近配色）
export const THEME_ALIASES = { rose: 'heritage', sky: 'island', emerald: 'forest', amber: 'food', indigo: 'city' };

export const DESIGNER_PALETTES = {
    ...THEME_PALETTES,
    ...Object.fromEntries(Object.entries(THEME_ALIASES).map(([old, key]) => [old, THEME_PALETTES[key]]))
};
