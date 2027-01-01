// 檢查事件綁定：
// 1. index.html、privacy.html、terms.html 與 src 內所有字串，發現任何行內事件屬性 (onclick="..."、onchange="..."、ondrop="..." 等) 就失敗。
//    事件一律寫成 data-action，由各畫面模組用 bindActions 註冊的分派表處理 (見 src\ui\actions.js)。
// 2. 用到的每個 data-action 名稱 (data-action="名稱" 或 actionAttrs('名稱'))，都必須在某個模組的分派表
//    (src 內 // BEGIN actions ... // END actions 之間的 '名稱': 處理函式) 裡有對應；分派表裡沒人用的名稱也算錯；
//    同一個名稱不可以出現在兩個檔案的分派表 (同一個檔案裡可以出現在不同事件種類，例如 click 與 drop)。
// 有問題時印出位置，並以非零結束碼退出。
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
// on 開頭的屬性名稱後面接引號。前面是 . 的是屬性指定 (el.onclick = ...)，不算
const inlineHandlerRe = /(?<![\w.$-])on[a-z]{3,}\s*=\s*\\?["']/g;
let inlineCount = 0;
for (const file of scanFiles) {
    const text = read(file);
    for (const m of text.matchAll(inlineHandlerRe)) {
        inlineCount++;
        problems.push(`${file}:${lineOf(text, m.index)}: 不可以用行內事件屬性，請改成 data-action：${m[0]}`);
    }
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
            if (defined.has(m[1]) && defined.get(m[1]) !== file) problems.push(`${file}: 分派表名稱 ${m[1]} 與 ${defined.get(m[1])} 重複`);
            defined.set(m[1], file);
        }
    }
}
for (const [name, where] of used) {
    if (!defined.has(name)) problems.push(`${where}: data-action="${name}" 沒有對應的處理函式 (分派表裡沒有這個名稱)`);
}
for (const [name, file] of defined) {
    if (!used.has(name)) problems.push(`${file}: 分派表的 ${name} 沒有任何 HTML 或字串用到，請移除`);
}

console.log(`行內事件屬性：${inlineCount} 個；data-action 名稱：用到 ${used.size} 個，分派表 ${defined.size} 個。`);
if (problems.length > 0) {
    console.error('\n❌ 事件綁定檢查失敗：');
    problems.forEach(p => console.error('   ' + p));
    process.exit(1);
}
console.log('✅ [PASS] 沒有行內事件屬性，每個 data-action 都有處理函式');
