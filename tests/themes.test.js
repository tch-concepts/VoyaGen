import assert from 'assert';
import fs from 'fs';
import { THEME_PALETTES, THEME_LABELS, THEME_ALIASES, DESIGNER_PALETTES } from '../src/data/themes.js';

console.log('測試主題調色盤 (themes)...\n');

const FIELDS = ['primary_dark', 'primary_mid', 'accent_primary', 'accent_light', 'accent_bg', 'accent_shadow', 'timeline_border',
    'btn_gradient_from', 'btn_gradient_to', 'btn_border', 'btn_shadow', 'milestone_bg_from', 'milestone_bg_to', 'milestone_border',
    'milestone_shadow', 'flight_text', 'map_hover', 'subtitle_text', 'date_text', 'hero_gradient_from', 'hero_gradient_via', 'hero_gradient_to'];
const HEX = /^#[0-9a-f]{6}$/i;
const RGBA = /^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(0|1|0?\.\d+)\s*\)$/;

function lum(hex) {
    const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function ratio(a, b) {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
}

let failed = 0;
function check(name, fn) {
    try { fn(); console.log(`[PASS] ${name}`); } catch (e) { console.error(`[FAIL] ${name}\n   ${e.message}`); failed++; }
}
function min(name, a, b, label) {
    const r = ratio(a, b);
    assert.ok(r >= 4.5, `${label} ${a} / ${b} = ${r.toFixed(2)}`);
    return r;
}

const keys = ['forest', 'island', 'city', 'heritage', 'food', 'classic'];
check('六種主題與顯示名稱', () => {
    assert.deepStrictEqual(Object.keys(THEME_PALETTES), keys);
    assert.deepStrictEqual(Object.keys(THEME_LABELS), keys);
});
check('舊色名別名都指向六種之一', () => {
    for (const [old, key] of Object.entries(THEME_ALIASES)) {
        assert.ok(keys.includes(key), old);
        assert.strictEqual(DESIGNER_PALETTES[old], THEME_PALETTES[key]);
    }
});
for (const k of keys) {
    const p = THEME_PALETTES[k];
    check(`${k} 欄位齊全且色碼合法`, () => {
        assert.deepStrictEqual(Object.keys(p).sort(), [...FIELDS].sort());
        for (const f of FIELDS) {
            const ok = f.endsWith('shadow') ? RGBA.test(p[f]) : HEX.test(p[f]);
            assert.ok(ok, `${f}: ${p[f]}`);
        }
    });
    check(`${k} 對比 >= 4.5`, () => {
        const nums = [];
        for (const f of ['accent_primary', 'date_text', 'flight_text']) {
            nums.push(`${f}/白 ${min(k, p[f], '#ffffff', f).toFixed(2)}`);
            nums.push(`${f}/bg ${min(k, p[f], p.accent_bg, f).toFixed(2)}`);
        }
        for (const f of ['hero_gradient_from', 'hero_gradient_via', 'hero_gradient_to']) {
            nums.push(`白/${f} ${min(k, '#ffffff', p[f], 'white').toFixed(2)}`);
            nums.push(`subtitle/${f} ${min(k, p.subtitle_text, p[f], 'subtitle').toFixed(2)}`);
        }
        nums.push(`白/btn_to ${min(k, '#ffffff', p.btn_gradient_to, 'white').toFixed(2)}`);
        console.log('   ' + nums.join(' | '));
    });
}
check('品牌色 (不跟主題的頁面) 對比 >= 4.5', () => {
    const css = fs.readFileSync(new URL('../assets/css/theme.css', import.meta.url), 'utf8');
    const get = (sel, prop) => {
        const m = css.match(new RegExp('\\' + sel + '\\s*\\{[^}]*?(?:^|[\\s;])' + prop + ':\\s*(#[0-9a-fA-F]{6})'));
        assert.ok(m, `${sel} ${prop}`);
        return m[1];
    };
    min('btn-brand', get('.btn-brand', 'color'), get('.btn-brand', 'background-color'), 'btn');
    min('btn-brand:hover', '#ffffff', get('.btn-brand:hover', 'background-color'), 'btn hover');
    min('outline', get('.btn-brand-outline', 'color'), get('.btn-brand-outline', 'background-color'), 'outline');
    min('notice title', get('.notice-brand-title', 'color'), get('.notice-brand', 'background-color'), 'title');
    min('notice text', get('.notice-brand-text', 'color'), get('.notice-brand', 'background-color'), 'text');
    min('notice icon', get('.notice-brand-icon', 'color'), get('.notice-brand', 'background-color'), 'icon');
});
if (failed) { console.error(`\n${failed} 項失敗`); process.exit(1); }
console.log('\n全部通過');
