/**
 * 套用主題顏色到頁面。原本在 src/render.js。
 */
import { voyaSafe } from './html.js';
import { DESIGNER_PALETTES, darkenHex, hexToRgba, lightenHex } from '../data/themes.js';

export function applyTheme(rawTheme) {
    const root = document.documentElement;
    if (typeof rawTheme === 'string') {
        rawTheme = { primary: rawTheme };
    }
    if (!rawTheme || typeof rawTheme !== 'object' || Array.isArray(rawTheme)) rawTheme = {};

    // 顏色值來自行程檔：無效的顏色當成沒填，下面每個變數都會明確落到預設色，
    // 所以不會留著上一個行程的顏色
    const theme = {};
    for (const [key, val] of Object.entries(rawTheme)) {
        if (key === 'primary') continue;
        const color = voyaSafe.safeCssColor(val);
        if (color) theme[key] = color;
    }
    theme.primary = (typeof rawTheme.primary === 'string') ? rawTheme.primary : '';

    const themeName = theme.primary.toLowerCase();
    const basePalette = DESIGNER_PALETTES[themeName] || null;

    const accentPrimary = voyaSafe.safeCssColor(theme.accent_primary) || (basePalette ? basePalette.accent_primary : '#0284c7');

    const computedHeroVia = (basePalette && basePalette.hero_gradient_via) ? basePalette.hero_gradient_via : darkenHex(accentPrimary, 0.35);
    const computedSubtitle = (basePalette && basePalette.subtitle_text) ? basePalette.subtitle_text : lightenHex(accentPrimary);
    const computedAccentLight = (basePalette && basePalette.accent_light) ? basePalette.accent_light : hexToRgba(accentPrimary, 0.35);
    const computedAccentBg = (basePalette && basePalette.accent_bg) ? basePalette.accent_bg : hexToRgba(accentPrimary, 0.08);
    const computedAccentShadow = (basePalette && basePalette.accent_shadow) ? basePalette.accent_shadow : hexToRgba(accentPrimary, 0.4);
    const computedTimelineBorder = (basePalette && basePalette.timeline_border) ? basePalette.timeline_border : hexToRgba(accentPrimary, 0.35);
    const computedDateText = (basePalette && basePalette.date_text) ? basePalette.date_text : accentPrimary;

    const computedTheme = {
        '--color-primary-dark': theme.primary_dark || (basePalette ? basePalette.primary_dark : '#0f172a'),
        '--color-primary-mid': theme.primary_mid || (basePalette ? basePalette.primary_mid : accentPrimary),
        '--color-accent-primary': accentPrimary,
        '--color-accent-light': theme.accent_light || computedAccentLight,
        '--color-accent-bg': theme.accent_bg || computedAccentBg,
        '--color-accent-shadow': theme.accent_shadow || computedAccentShadow,
        '--color-timeline-border': theme.timeline_border || computedTimelineBorder,
        '--color-btn-gradient-from': theme.btn_gradient_from || (basePalette ? basePalette.btn_gradient_from : accentPrimary),
        '--color-btn-gradient-to': theme.btn_gradient_to || (basePalette ? basePalette.btn_gradient_to : accentPrimary),
        '--color-btn-border': theme.btn_border || (basePalette ? basePalette.btn_border : accentPrimary),
        '--color-btn-shadow': theme.btn_shadow || (basePalette ? basePalette.btn_shadow : hexToRgba(accentPrimary, 0.25)),
        '--color-milestone-bg-from': theme.milestone_bg_from || (basePalette ? basePalette.milestone_bg_from : computedAccentBg),
        '--color-milestone-bg-to': theme.milestone_bg_to || (basePalette ? basePalette.milestone_bg_to : hexToRgba(accentPrimary, 0.15)),
        '--color-milestone-border': theme.milestone_border || (basePalette ? basePalette.milestone_border : computedTimelineBorder),
        '--color-milestone-shadow': theme.milestone_shadow || (basePalette ? basePalette.milestone_shadow : hexToRgba(accentPrimary, 0.08)),
        '--color-flight-text': theme.flight_text || (basePalette ? basePalette.flight_text : accentPrimary),
        '--color-map-hover': theme.map_hover || (basePalette ? basePalette.map_hover : accentPrimary),
        '--color-subtitle-text': theme.subtitle_text || computedSubtitle,
        '--color-date-text': theme.date_text || computedDateText,
        '--color-hero-gradient-from': theme.hero_gradient_from || (basePalette ? basePalette.hero_gradient_from : '#0f172a'),
        '--color-hero-gradient-via': theme.hero_gradient_via || computedHeroVia,
        '--color-hero-gradient-to': theme.hero_gradient_to || (basePalette ? basePalette.hero_gradient_to : '#1e1b4b'),
        '--color-logo-gradient-from': theme.btn_gradient_from || (basePalette ? basePalette.btn_gradient_from : '#4f46e5'),
        '--color-logo-gradient-to': accentPrimary || (basePalette ? basePalette.accent_primary : '#6366f1')
    };

    // 每個變數都設定；萬一算出來的值無效，改設預設的中性色
    for (const [cssVar, val] of Object.entries(computedTheme)) {
        root.style.setProperty(cssVar, voyaSafe.safeCssColor(val) || '#475569');
    }

    const faviconColor = accentPrimary;
    const faviconEl = document.getElementById("favicon");
    if (faviconEl) {
        const svgContent = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='14' fill='${encodeURIComponent(faviconColor)}'/><path d='M16 2 A14 14 0 0 0 2 16 A14 14 0 0 0 16 30 A14 14 0 0 0 30 16 A14 14 0 0 0 16 2 Z' fill='none' stroke='white' stroke-width='1.5' opacity='0.3'/><path d='M16 2 Q22 16 16 30 Q10 16 16 2' fill='none' stroke='white' stroke-width='1.5' opacity='0.4'/><path d='M2 16 H30' fill='none' stroke='white' stroke-width='1.5' opacity='0.4'/><path d='M12 18 L24 8 L20 22 L16 19 L12 18 Z M16 19 L24 8 L12 18 Z' fill='white'/></svg>`;
        faviconEl.href = `data:image/svg+xml,${svgContent}`;
    }
}
