// 檢查事件綁定：
// 1. 行內事件屬性 (onclick="..." 等) 過渡期：呼叫的名稱必須在 src\main.js 的暫時橋接清單 (BEGIN/END handler-bridge) 裡；
//    橋接清單刪除後 (7e 完成)：發現任何行內事件屬性就失敗。
// 2. data-action：index.html、privacy.html、terms.html 與 src 內所有字串用到的每個名稱 (data-action="名稱" 或 actionAttrs('名稱'))，
//    都必須在某個模組的分派表 (src 內 // BEGIN actions ... // END actions 之間的 '名稱': 處理函式) 裡有對應；
//    分派表裡沒人用的名稱也算錯。
// 掃描 index.html、privacy.html、terms.html 與 src\**\*.js。有問題時印出位置，並以非零結束碼退出。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(rootDir, 'src');
// src 下所有 .js (含子資料夾)
const srcFiles = fs.readdirSync(srcDir, { recursive: true }).filter(f => f.endsWith('.js')).map(f => path.join('src', f)).sort();
const scanFiles = ['index.html', 'privacy.html', 'terms.html', ...srcFiles];
const read = (file) => fs.readFileSync(path.join(rootDir, file), 'utf8');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const problems = [];

// ---------- 1. 行內事件屬性 ----------
// 瀏覽器內建或事件裡才有的名稱，不需要在 src 定義 (只用於過渡期)
const BUILTINS = new Set([
    'this', 'event', 'document', 'window', 'globalThis', 'alert', 'confirm', 'prompt', 'console', 'location', 'history',
    'navigator', 'Math', 'JSON', 'Number', 'String', 'Boolean', 'Array', 'Object', 'Date', 'parseInt', 'parseFloat',
    'encodeURIComponent', 'decodeURIComponent', 'setTimeout', 'clearTimeout',
    'true', 'false', 'null', 'undefined', 'return', 'new', 'typeof', 'void', 'if', 'else', 'function', 'var', 'let', 'const'
]);
const WINDOW_BUILTINS = new Set(['open', 'opener', 'close', 'print', 'location', 'history', 'document']);

const bridge = new Set();
const mainText = read(path.join('src', 'main.js'));
const bridgeMatch = mainText.match(/\/\/ BEGIN handler-bridge([\s\S]*?)\/\/ END handler-bridge/);
if (bridgeMatch) {
    const body = (bridgeMatch[1].match(/Object\.assign\(window,\s*\{([\s\S]*?)\}\s*\)/) || [])[1] || '';
    for (const m of body.replace(/\/\/.*$/gm, '').matchAll(/[A-Za-z_$][\w$]*/g)) bridge.add(m[0]);
}

// 行內事件屬性 (也處理 JS 字串裡跳脫過的 \")；前面是 . 的是屬性指定 (el.onclick = ...)，不算
const attrRe = /(?<![\w.$-])on[a-z]{3,}\s*=\s*(?:\\?"((?:[^"\\]|\\.)*?)\\?"|'([^']*)')/g;
const inlineHandlerRe = /(?<![\w.$-])on[a-z]{3,}\s*=\s*\\?["']/;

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

let handlerCount = 0;
const usedByHandlers = new Set();
for (const file of scanFiles) {
    const text = read(file);
    if (!bridgeMatch) {
        // 嚴格模式：任何行內事件屬性都失敗
        for (const m of text.matchAll(new RegExp(inlineHandlerRe.source, 'g'))) {
            handlerCount++;
            problems.push(`${file}:${lineOf(text, m.index)}: 不可以用行內事件屬性，請改成 data-action：${m[0]}`);
        }
        continue;
    }
    for (const m of text.matchAll(attrRe)) {
        const code = m[1] !== undefined ? m[1] : m[2];
        const line = lineOf(text, m.index);
        handlerCount++;
        for (const n of namesIn(code)) {
            usedByHandlers.add(n);
            if (!bridge.has(n)) problems.push(`${file}:${line}: 行內事件用到的名稱不在 src\\main.js 的 handler-bridge 清單：${n}`);
        }
    }
}
for (const n of bridge) {
    if (!usedByHandlers.has(n)) problems.push(`src\\main.js: handler-bridge 清單的 ${n} 沒有任何行內事件用到，請移除`);
}

// ---------- 2. data-action 與分派表 ----------
const used = new Map(); // 名稱 -> 第一個使用位置
const usedRe = /data-action="([a-z][a-z0-9-]*)"|actionAttrs\(\s*'([a-z][a-z0-9-]*)'/g;
const defined = new Map(); // 名稱 -> 分派表所在檔案
for (const file of scanFiles) {
    const text = read(file);
    for (const m of text.matchAll(usedRe)) {
        const name = m[1] || m[2];
        if (!used.has(name)) used.set(name, `${file}:${lineOf(text, m.index)}`);
    }
    for (const block of text.matchAll(/\/\/ BEGIN actions([\s\S]*?)\/\/ END actions/g)) {
        for (const m of block[1].matchAll(/^\s*'([a-z][a-z0-9-]*)'\s*:/gm)) {
            // 同一個名稱可以出現在同一個檔案的不同事件種類 (例如 click 與 dragstart)，不可以跨檔案重複
            if (defined.has(m[1]) && defined.get(m[1]) !== file) problems.push(`${file}: 分派表名稱 ${m[1]} 與 ${defined.get(m[1])} 重複`);
            defined.set(m[1], file);
        }
    }
}
// 過渡期：行程庫卡片按鈕原本用 addEventListener 綁定，還沒搬進分派表 (行程庫提交時移除)
const LEGACY_DIRECT_BINDING = new Set(['share', 'download', 'pdf', 'trash']);
for (const [name, where] of used) {
    if (!defined.has(name) && !LEGACY_DIRECT_BINDING.has(name)) problems.push(`${where}: data-action="${name}" 沒有對應的處理函式 (分派表裡沒有這個名稱)`);
}
for (const [name, file] of defined) {
    if (!used.has(name)) problems.push(`${file}: 分派表的 ${name} 沒有任何 HTML 或字串用到，請移除`);
}

console.log(`行內事件屬性：${handlerCount} 個${bridgeMatch ? `(過渡期，橋接清單 ${bridge.size} 個名稱)` : ''}；data-action 名稱：用到 ${used.size} 個，分派表 ${defined.size} 個。`);
if (problems.length > 0) {
    console.error('\n❌ 事件綁定檢查失敗：');
    problems.forEach(p => console.error('   ' + p));
    process.exit(1);
}
console.log('✅ [PASS] 事件綁定檢查通過');
