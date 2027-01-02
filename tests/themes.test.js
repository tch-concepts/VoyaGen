import assert from 'assert';
import fs from 'fs';
import { THEME_PALETTES, THEME_SWATCH, THEME_LABELS, THEME_ALIASES, DESIGNER_PALETTES, lightenHex } from '../src/data/themes.js';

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
// 行程頁共用類別 (.text-theme、.link-theme、.btn-theme、.seg-theme-on、.toast-info-theme) 在六個主題下的文字對比
function mix(hex, pct, base = '#ffffff') {
    const c = i => Math.round(parseInt(hex.slice(i, i + 2), 16) * pct + parseInt(base.slice(i, i + 2), 16) * (1 - pct));
    return '#' + [1, 3, 5].map(i => c(i).toString(16).padStart(2, '0')).join('');
}
for (const k of keys) {
    const p = THEME_PALETTES[k];
    check(`${k} 共用類別對比 >= 4.5`, () => {
        min(k, p.accent_primary, '#ffffff', 'text-theme');
        min(k, p.primary_mid, '#ffffff', 'link-theme:hover');
        min(k, '#ffffff', p.btn_gradient_from, 'btn-theme from');
        min(k, '#ffffff', p.btn_gradient_to, 'btn-theme to');
        min(k, p.primary_mid, mix(p.accent_primary, 0.14), 'seg-theme-on');
        min(k, p.subtitle_text, '#0f172a', 'toast-info-theme');
        min(k, '#ffffff', p.primary_mid, 'modal-header-theme (視窗上方橫條白字)');
        assert.ok(HEX.test(THEME_SWATCH[k]), `${k} 缺少 THEME_SWATCH`);
    });
}
check('色塊代表色：六個主題各不相同', () => {
    const vals = keys.map(k => THEME_SWATCH[k]);
    assert.strictEqual(new Set(vals).size, keys.length);
});
check('標題區動作鈕 (.btn-hero-action)：白色疊 28% (hover) 在 banner 中段色上，白圖示對比 >= 3', () => {
    const css = fs.readFileSync(new URL('../assets/css/theme.css', import.meta.url), 'utf8');
    assert.ok(/\.btn-hero-action:hover\s*\{[^}]*rgba\(255, 255, 255, 0\.28\)/.test(css));
    for (const k of keys) {
        const r = ratio('#ffffff', mix('#ffffff', 0.28, THEME_PALETTES[k].hero_gradient_via));
        assert.ok(r >= 3, `${k} ${r.toFixed(2)}`);
    }
});
check('視窗橫條 .modal-header-theme 使用 --color-primary-mid', () => {
    const css = fs.readFileSync(new URL('../assets/css/theme.css', import.meta.url), 'utf8');
    assert.ok(/\.modal-header-theme\s*\{[^}]*var\(--color-primary-mid\)/.test(css));
});
check('品牌共用類別對比 >= 4.5', () => {
    const css = fs.readFileSync(new URL('../assets/css/theme.css', import.meta.url), 'utf8');
    const get = (sel, prop) => {
        const m = css.match(new RegExp('\\' + sel + '\\s*\\{[^}]*?(?:^|[\\s;])' + prop + ':\\s*(#[0-9a-fA-F]{6})'));
        assert.ok(m, `${sel} ${prop}`);
        return m[1];
    };
    min('text-brand', get('.text-brand', 'color'), '#ffffff', 'text-brand');
    min('text-brand-on-dark', get('.text-brand-on-dark', 'color'), '#0f172a', 'text-brand-on-dark');
    min('btn-brand-soft', get('.btn-brand-soft', 'color'), get('.btn-brand-soft', 'background-color'), 'btn-brand-soft');
    min('btn-brand-soft:hover', get('.btn-brand-soft', 'color'), get('.btn-brand-soft:hover', 'background-color'), 'btn-brand-soft hover');
    min('notice-brand-soft', get('.notice-brand-soft', 'color'), get('.notice-brand-soft', 'background-color'), 'notice-brand-soft');
    min('nav-active-brand', get('.nav-active-brand', 'color'), get('.nav-active-brand', 'background-color'), 'nav-active-brand');
    min('icon-brand-soft', get('.icon-brand-soft', 'color'), get('.icon-brand-soft', 'background-color'), 'icon-brand-soft');
});
// 防回歸：畫面程式不再寫死 indigo、sky、blue 等強調色 Tailwind 類別 (改用 theme.css 的共用類別)。
// 含 privacy.html、terms.html (改用品牌類別)
check('index.html、privacy.html、terms.html 與 src 不再寫死強調色類別', () => {
    const root = new URL('../', import.meta.url);
    const files = ['index.html', 'privacy.html', 'terms.html'];
    const walk = dir => {
        for (const e of fs.readdirSync(new URL(dir, root), { withFileTypes: true })) {
            const rel = dir + e.name;
            if (e.isDirectory()) walk(rel + '/');
            else if (e.name.endsWith('.js')) files.push(rel);
        }
    };
    walk('src/');
    const BAD = /(?:^|[\s"'`:])(?:[a-z-]+:)*(?:bg|text|border|ring|from|via|to|outline|shadow|accent|decoration)-(?:indigo|sky|blue|violet|purple|cyan)-\d{2,3}(?:\/\d+)?\b/;
    const hits = [];
    for (const f of files) {
        const text = fs.readFileSync(new URL(f, root), 'utf8')
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .split('\n').map(l => l.replace(/^\s*\/\/.*$/, ''));
        text.forEach((l, i) => { const m = l.match(BAD); if (m) hits.push(`${f}:${i + 1} ${m[0].trim()}`); });
    }
    assert.deepStrictEqual(hits, []);
});check('拖曳放置提示改用主題類別 (不再寫死 amber)', () => {
    for (const f of ['src/views/trip/editor.js', 'src/views/trip/trip.js']) {
        const t = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
        assert.ok(!/ring-amber-400|bg-amber-50\/30|bg-amber-100|border-amber-400/.test(t), f);
    }
});
check('非行程頁重設色是品牌藍紫，toast 一般訊息對比 >= 4.5', () => {
    const t = fs.readFileSync(new URL('../src/router.js', import.meta.url), 'utf8');
    const m = t.match(/accent_primary:\s*'(#[0-9a-fA-F]{6})'/);
    assert.ok(m, 'router accent_primary');
    assert.strictEqual(m[1].toLowerCase(), '#4f46e5');
    // 沒有調色盤時副標字色 = lightenHex(accent_primary) (src/ui/theme.js)；toast 深底 bg-slate-900
    min('router toast', lightenHex(m[1]), '#0f172a', 'toast-info-theme (非行程頁)');
});
check('privacy/terms 的品牌類別與 theme.css 同值', () => {
    const theme = fs.readFileSync(new URL('../assets/css/theme.css', import.meta.url), 'utf8');
    const policy = fs.readFileSync(new URL('../src/styles/policy.css', import.meta.url), 'utf8');
    for (const rule of ['.text-brand { color: #4f46e5; }', '.link-brand { color: #4f46e5; }']) {
        assert.ok(theme.includes(rule), 'theme.css ' + rule);
        assert.ok(policy.includes(rule), 'policy.css ' + rule);
    }
    assert.ok(/\.link-brand:hover[^{]*\{ color: #3730a3; \}/.test(theme) && policy.includes('.link-brand:hover { color: #3730a3; }'), 'link-brand:hover');
});if (failed) { console.error(`\n${failed} 項失敗`); process.exit(1); }
console.log('\n全部通過');
