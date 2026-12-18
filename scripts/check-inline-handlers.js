// 檢查行內事件 (onclick="..." 等) 呼叫的名稱，在 src\*.js 裡都有定義。
// 掃描 index.html、privacy.html、terms.html 與 src\*.js (含拼接字串裡的 on<事件>="...")。
// 找不到定義時印出位置，並以非零結束碼退出。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(rootDir, 'src');
const srcFiles = fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).map(f => path.join('src', f));
const scanFiles = ['index.html', 'privacy.html', 'terms.html', ...srcFiles];

// 瀏覽器內建或事件裡才有的名稱，不需要在 src 定義
const BUILTINS = new Set([
    'this', 'event', 'document', 'window', 'globalThis', 'alert', 'confirm', 'prompt', 'console', 'location', 'history',
    'navigator', 'Math', 'JSON', 'Number', 'String', 'Boolean', 'Array', 'Object', 'Date', 'parseInt', 'parseFloat',
    'encodeURIComponent', 'decodeURIComponent', 'setTimeout', 'clearTimeout',
    'true', 'false', 'null', 'undefined', 'return', 'new', 'typeof', 'void', 'if', 'else', 'function', 'var', 'let', 'const'
]);

// window 本身的內建成員 (例如 window.open)，不需要在 src 定義
const WINDOW_BUILTINS = new Set(['open', 'opener', 'close', 'print', 'location', 'history', 'document']);

// 1. 收集 src\*.js 裡定義的名稱：頂層宣告 (第 0 欄開頭) 與 window.X / globalThis.X 的指定
const defined = new Set();
for (const file of srcFiles) {
    const text = fs.readFileSync(path.join(rootDir, file), 'utf8');
    for (const m of text.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) defined.add(m[1]);
    for (const m of text.matchAll(/^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) defined.add(m[1]);
    for (const m of text.matchAll(/\b(?:window|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) defined.add(m[1]);
}

// 2. 掃描行內事件 (也處理 JS 字串裡跳脫過的 \")
const attrRe = /\bon[a-z]{3,}\s*=\s*(?:\\?"((?:[^"\\]|\\.)*?)\\?"|'([^']*)')/g;
let handlerCount = 0;
const problems = [];

function namesIn(code) {
    const cleaned = code
        .replace(/\$\{[^}]*\}/g, '')
        .replace(/'(?:[^'\\]|\\.)*'/g, "''")
        .replace(/"(?:[^"\\]|\\.)*"/g, '""')
        .replace(/&quot;/g, '"');
    const names = new Set();
    for (const m of cleaned.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$]*)*)/g)) {
        let root = m[1];
        if (root === 'window' || root === 'globalThis') {
            const second = m[2].split('.')[1];
            if (!second || WINDOW_BUILTINS.has(second)) continue;
            root = second;
        }
        if (!BUILTINS.has(root)) names.add(root);
    }
    return [...names];
}

for (const file of scanFiles) {
    const text = fs.readFileSync(path.join(rootDir, file), 'utf8');
    for (const m of text.matchAll(attrRe)) {
        const code = m[1] !== undefined ? m[1] : m[2];
        const line = text.slice(0, m.index).split('\n').length;
        const names = namesIn(code);
        handlerCount++;
        console.log(`${file}:${line}: ${m[0].split('=')[0].trim()} -> ${names.join(', ') || '(無)'}`);
        for (const n of names) {
            if (!defined.has(n)) problems.push(`${file}:${line}: 找不到定義：${n}`);
        }
    }
}

console.log(`\n共 ${handlerCount} 個行內事件，${defined.size} 個 src 內定義的名稱。`);
if (problems.length > 0) {
    console.error('\n❌ 下列行內事件呼叫了沒有定義的名稱：');
    problems.forEach(p => console.error('   ' + p));
    process.exit(1);
}
console.log('✅ [PASS] 所有行內事件呼叫的名稱都有定義');
