// 檢查 Tailwind 類別是否都進了建置後的 CSS (取代截圖比對)：
// 1. 從 index.html、privacy.html、terms.html 與 src\**\*.js 收集類別字樣：
//    - class="..." 屬性 (含 JS 範本字串裡的)、classList.add/remove/toggle/replace(...)、className = '...'
//    - 其他字串裡「每個字都長得像 Tailwind 工具類別」的字串 (例如先存在變數裡的類別)
// 2. 執行 vite build (輸出到暫存資料夾，不動 dist)，確認每個類別都有對應的 CSS 選擇器 (含 theme.css 與 Font Awesome)
// 3. 用字串拼接組出的類別 (含 ${...}) 建置版掃不到，必須列在下面的 DYNAMIC_ALLOWED，否則視為錯誤
// 缺的類別若只是給程式用的標記 (沒有樣式)，要明確列在 MARKER_ALLOWED。
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 執行時用 ${...} 拼出的類別前綴。theme.css 的自訂類別不是 Tailwind，由 EXPECT_PREFIX_IN_CSS 檢查至少有一條對應規則
const DYNAMIC_ALLOWED = {
    'timeline-item-': 'theme.css 自訂類別 (src/views/trip/timeline.js 依主題名稱拼出)',
    'map-link-': 'theme.css 自訂類別 (同上)',
    'note-box-': 'theme.css 自訂類別 (同上)',
};
// 沒有樣式、只給程式或 CSS 選擇器當標記的類別
const MARKER_ALLOWED = new Set([
    // 沒有任何樣式、只給程式 querySelector 或當動作名稱用的標記
    'app-view', 'nav-link', 'dashboard-checkbox', 'select-item', 'voya-share-menu',
    'bullet-input', 'bullet-row', 'note-row', 'note-title-input', 'note-icon-input', 'note-icon-btn', 'note-icon-custom', 'note-content-input', 'edit-pencil',
    // 原本就沒有定義 (Tailwind 預設沒有，theme.css 也沒有)，CDN 版同樣沒有效果
    'animate-fade-in',
    // timeline.js 裡 colorTheme || 'theme' 的字面值，實際類別是 map-link-theme (由 DYNAMIC_ALLOWED 檢查)
    'theme',
]);

const TW_LIKE = /^(?:(?:[a-z-]+):)*-?(?:flex|grid|block|inline|inline-block|inline-flex|hidden|relative|absolute|fixed|sticky|static|italic|underline|uppercase|lowercase|capitalize|truncate|container|sr-only|(?:bg|text|border|ring|shadow|from|via|to|fill|stroke|divide|outline|accent|decoration|placeholder|caret)-[a-z0-9-/\[\]#.%]+|(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|w|h|min-w|max-w|min-h|max-h|gap|gap-x|gap-y|space-x|space-y|top|right|bottom|left|inset|z|order|col-span|row-span|grow|shrink|basis|opacity|rotate|scale|translate-x|translate-y|duration|delay)-[a-z0-9-/\[\]#.%]+|rounded(?:-[a-z0-9-]+)?|border|shadow|font-[a-z]+|leading-[a-z0-9.]+|tracking-[a-z]+|items-[a-z]+|justify-[a-z]+|self-[a-z]+|content-[a-z]+|overflow-[a-z]+|cursor-[a-z-]+|select-[a-z]+|pointer-events-[a-z]+|transition(?:-[a-z]+)?|transform|object-[a-z-]+|aspect-[a-z0-9\[\]/]+|whitespace-[a-z-]+|break-[a-z]+|list-[a-z]+|animate-[a-z-]+|flex-[a-z0-9-]+|grid-[a-z0-9-]+|line-clamp-[0-9]+|fa(?:-[a-z0-9-]+)?)$/;

function listFiles(dir, ext) {
    let out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out = out.concat(listFiles(p, ext));
        else if (e.name.endsWith(ext)) out.push(p);
    }
    return out;
}

const PLACEHOLDER = '\u0001';

// 把一段類別字串拆成字；${...} 內的字串字面值另外當作類別字串，${...} 本身換成佔位符
function splitClasses(text, sink) {
    let flat = '';
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '$' && text[i + 1] === '{') {
            let depth = 1, j = i + 2;
            for (; j < text.length && depth > 0; j++) {
                if (text[j] === '{') depth++;
                else if (text[j] === '}') depth--;
            }
            const expr = text.slice(i + 2, j - 1);
            for (const m of expr.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) splitClasses(m[2], sink);
            flat += PLACEHOLDER;
            i = j - 1;
        } else flat += text[i];
    }
    for (const tok of flat.split(/\s+/)) if (tok) sink(tok);
}

function collect(file, text, found) {
    const add = (tok, via) => {
        if (!found.has(tok)) found.set(tok, new Set());
        found.get(tok).add(path.relative(rootDir, file).replace(/\\/g, '/') + ' (' + via + ')');
    };
    // class="..." / class='...'：掃到對應的引號為止，跳過 ${...}
    for (const m of text.matchAll(/\bclass\s*=\s*(["'])/g)) {
        const q = m[1];
        let i = m.index + m[0].length, depth = 0, start = i;
        for (; i < text.length; i++) {
            if (text[i] === '$' && text[i + 1] === '{') { depth++; i++; continue; }
            if (depth > 0) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; continue; }
            if (text[i] === q) break;
        }
        splitClasses(text.slice(start, i), t => add(t, 'class='));
    }
    // classList.add('a', 'b') 等
    for (const m of text.matchAll(/classList\s*\.\s*(?:add|remove|toggle|replace|contains)\s*\(([^)]*)\)/g)) {
        for (const s of m[1].matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) splitClasses(s[2], t => add(t, 'classList'));
    }
    // className = '...' / className += '...'
    for (const m of text.matchAll(/className\s*\+?=\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) splitClasses(m[2], t => add(t, 'className'));
    // 任何 字-+${ 的拼接 (class 屬性以外的地方也算)：記為動態前綴
    if (file.endsWith('.js')) for (const m of text.matchAll(/([A-Za-z][A-Za-z0-9_-]*-)\\$\\{/g)) add(m[1] + PLACEHOLDER, 'concat');
    // 其他字串：每個字都像 Tailwind 工具類別才算 (避免把一般文字當類別)
    if (file.endsWith('.js')) {
        for (const m of text.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
            const toks = m[2].split(/\s+/).filter(Boolean);
            if (toks.length && toks.every(t => TW_LIKE.test(t) && !t.includes('${'))) toks.forEach(t => add(t, 'string'));
        }
    }
}

const found = new Map();
const files = ['index.html', 'privacy.html', 'terms.html'].map(f => path.join(rootDir, f)).concat(listFiles(path.join(rootDir, 'src'), '.js'));
for (const f of files) collect(f, fs.readFileSync(f, 'utf8'), found);

// 建置到暫存資料夾
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voyagen-tw-'));
const vite = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
const r = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: rootDir, encoding: 'utf8' });
if (r.status !== 0) {
    console.error('vite build 失敗：\n' + (r.stdout || '') + (r.stderr || ''));
    process.exit(1);
}
const cssFiles = listFiles(outDir, '.css');
const css = cssFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');
fs.rmSync(outDir, { recursive: true, force: true });
if (!css) { console.error('建置結果沒有 CSS'); process.exit(1); }

// 選擇器裡的跳脫：非 [A-Za-z0-9_-] 的字元前面加反斜線
const hasSelector = cls => css.includes('.' + cls.replace(/[^A-Za-z0-9_-]/g, c => '\\' + c));

const dynamic = [], missing = [];
let checked = 0;
for (const [tok, where] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
    const via = [...where][0];
    if (tok.includes(PLACEHOLDER)) {
        if (tok === PLACEHOLDER) continue; // 整個類別字串由變數提供 (例如 toast 的 bgClass)，變數的值是別處的字面值，已另外收集
        const shown = tok.replace(new RegExp(PLACEHOLDER, 'g'), '${…}');
        const prefix = tok.split(PLACEHOLDER)[0];
        if (!(prefix in DYNAMIC_ALLOWED)) dynamic.push(`${shown}  ← ${via}`);
        else if (!css.includes('.' + prefix)) missing.push(`${shown}  (動態類別在 CSS 裡一條 ${prefix}* 規則都沒有) ← ${via}`);
        continue;
    }
    checked++;
    if (hasSelector(tok) || MARKER_ALLOWED.has(tok)) continue;
    missing.push(`${tok}  ← ${via}`);
}

console.log(`檢查 ${files.length} 個檔案、${checked} 個靜態類別、${Object.keys(DYNAMIC_ALLOWED).length} 個允許的動態前綴`);
let bad = false;
if (dynamic.length) { bad = true; console.error('\n❌ 用拼接組出、也不在 DYNAMIC_ALLOWED 的類別 (建置版掃不到)：\n  ' + dynamic.join('\n  ')); }
if (missing.length) { bad = true; console.error('\n❌ 沒有出現在建置後 CSS 的類別：\n  ' + missing.join('\n  ')); }
if (bad) process.exit(1);
console.log('✅ 所有類別都在建置後的 CSS 裡');
