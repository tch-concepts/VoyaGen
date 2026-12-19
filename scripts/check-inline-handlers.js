// 檢查行內事件 (onclick="..." 等) 呼叫的名稱：必須在 src\main.js 的暫時橋接清單裡，
// 或是還沒轉成模組的經典腳本定義的，或是瀏覽器內建。模組不再自動掛 window，漏接就會按鈕壞掉。
// 掃描 index.html、privacy.html、terms.html 與 src\*.js (含拼接字串裡的 on<事件>="...")。
// 找不到定義時印出位置，並以非零結束碼退出。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(rootDir, 'src');
// src 下所有 .js (含子資料夾)
const srcFiles = fs.readdirSync(srcDir, { recursive: true }).filter(f => f.endsWith('.js')).map(f => path.join('src', f)).sort();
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

// 1. 收集「行內事件可以用」的名稱：
//    a. src\main.js 暫時橋接清單 (BEGIN / END handler-bridge 標記之間的 Object.assign(window, {...}))：
//       模組不再自動掛 window，行內事件只能用這個清單裡的名稱 (7e 改成 data-action 後刪除)
//    b. 還沒轉成模組的經典腳本 (沒有 import / export)：頂層宣告與 window.X / globalThis.X 的指定
const defined = new Set();
const bridge = new Set();
const mainText = fs.readFileSync(path.join(srcDir, 'main.js'), 'utf8');
const bridgeMatch = mainText.match(/\/\/ BEGIN handler-bridge([\s\S]*?)\/\/ END handler-bridge/);
if (!bridgeMatch) {
    console.error('❌ src\\main.js 找不到 // BEGIN handler-bridge ... // END handler-bridge 清單');
    process.exit(1);
}
const bridgeBody = (bridgeMatch[1].match(/Object\.assign\(window,\s*\{([\s\S]*?)\}\s*\)/) || [])[1] || '';
for (const m of bridgeBody.replace(/\/\/.*$/gm, '').matchAll(/[A-Za-z_$][\w$]*/g)) bridge.add(m[0]);
bridge.forEach(n => defined.add(n));
for (const file of srcFiles) {
    const text = fs.readFileSync(path.join(rootDir, file), 'utf8');
    if (/^(?:import|export)\s/m.test(text)) continue; // 已是模組：只靠 main.js 清單
    for (const m of text.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) defined.add(m[1]);
    for (const m of text.matchAll(/^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) defined.add(m[1]);
    for (const m of text.matchAll(/\b(?:window|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) defined.add(m[1]);
}

// 2. 掃描行內事件 (也處理 JS 字串裡跳脫過的 \")
const attrRe = /\bon[a-z]{3,}\s*=\s*(?:\\?"((?:[^"\\]|\\.)*?)\\?"|'([^']*)')/g;
let handlerCount = 0;
const problems = [];
const usedByHandlers = new Set();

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
            usedByHandlers.add(n);
            if (!defined.has(n)) problems.push(`${file}:${line}: 找不到定義 (模組不再自動掛 window，請加進 src\\main.js 的 handler-bridge 清單)：${n}`);
        }
    }
}

// 清單只列行內事件實際用到的名稱
for (const n of bridge) {
    if (!usedByHandlers.has(n)) problems.push(`src\\main.js: handler-bridge 清單的 ${n} 沒有任何行內事件用到，請移除`);
}

console.log(`\n共 ${handlerCount} 個行內事件，${defined.size} 個可用名稱 (其中 ${bridge.size} 個在 main.js 清單)。`);
if (problems.length > 0) {
    console.error('\n❌ 下列行內事件呼叫了沒有定義的名稱，或清單有多餘的名稱：');
    problems.forEach(p => console.error('   ' + p));
    process.exit(1);
}
console.log('✅ [PASS] 所有行內事件呼叫的名稱都有定義');
