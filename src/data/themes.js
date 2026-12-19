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
    city: {
        primary_dark: '#0c0a24', primary_mid: '#312e81', accent_primary: '#4f46e5', accent_light: '#a5b4fc',
        accent_bg: '#eef2ff', accent_shadow: 'rgba(79, 70, 229, 0.35)', timeline_border: '#c7d2fe',
        btn_gradient_from: '#312e81', btn_gradient_to: '#4f46e5', btn_border: '#312e81', btn_shadow: 'rgba(79, 70, 229, 0.25)',
        milestone_bg_from: '#eef2ff', milestone_bg_to: '#e0e7ff', milestone_border: '#c7d2fe', milestone_shadow: 'rgba(79, 70, 229, 0.08)',
        flight_text: '#4338ca', map_hover: '#3730a3', subtitle_text: '#c7d2fe', date_text: '#4338ca',
        hero_gradient_from: '#0c0a24', hero_gradient_via: '#312e81', hero_gradient_to: '#1e1b4b'
    },
    heritage: {
        primary_dark: '#1a0b0b', primary_mid: '#7f1d1d', accent_primary: '#b91c1c', accent_light: '#fca5a5',
        accent_bg: '#fef2f2', accent_shadow: 'rgba(185, 28, 28, 0.35)', timeline_border: '#fecaca',
        btn_gradient_from: '#7f1d1d', btn_gradient_to: '#b91c1c', btn_border: '#7f1d1d', btn_shadow: 'rgba(185, 28, 28, 0.25)',
        milestone_bg_from: '#fef2f2', milestone_bg_to: '#fee2e2', milestone_border: '#fecaca', milestone_shadow: 'rgba(185, 28, 28, 0.08)',
        flight_text: '#991b1b', map_hover: '#7f1d1d', subtitle_text: '#fecaca', date_text: '#991b1b',
        hero_gradient_from: '#1a0b0b', hero_gradient_via: '#7f1d1d', hero_gradient_to: '#2a1414'
    },
    food: {
        primary_dark: '#1c140a', primary_mid: '#78350f', accent_primary: '#b45309', accent_light: '#fcd34d',
        accent_bg: '#fffbeb', accent_shadow: 'rgba(180, 83, 9, 0.35)', timeline_border: '#fde68a',
        btn_gradient_from: '#78350f', btn_gradient_to: '#b45309', btn_border: '#78350f', btn_shadow: 'rgba(180, 83, 9, 0.25)',
        milestone_bg_from: '#fffbeb', milestone_bg_to: '#fef3c7', milestone_border: '#fde68a', milestone_shadow: 'rgba(180, 83, 9, 0.08)',
        flight_text: '#92400e', map_hover: '#78350f', subtitle_text: '#fde68a', date_text: '#92400e',
        hero_gradient_from: '#1c140a', hero_gradient_via: '#78350f', hero_gradient_to: '#2a1d10'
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
