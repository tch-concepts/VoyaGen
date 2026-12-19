// 靜態檢查 src\**\*.js (含子資料夾) 的 ES 模組匯入匯出（不執行程式）：
// 1. 相對匯入的檔案存在；匯入的名稱在對方檔案有 export
// 2. 沒有「已不是全域」的裸名稱：用到其他模組 export 的名稱卻沒有匯入或自己宣告
// 4. 分層規則：data 不得匯入 services/ui/views；services 不得匯入 ui/views
// 3. 沒有 window.<模組匯出的名稱> / globalThis.<…>（改成直接匯入；main.js 的暫時橋接除外）
// 還沒轉成模組的經典腳本（沒有 import / export）略過，但它們的全域名稱不算「已不是全域」。
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(rootDir, 'src');
// 借用 Vite 內建的剖析器 (rolldown/utils)，不另外加相依套件
const require = createRequire(path.join(rootDir, 'package.json'));
const { parseSync } = await import(pathToFileURL(require.resolve('rolldown/utils')).href);

// 例外：目前沒有。模組匯出的名稱一律直接匯入，不經過 window
const WINDOW_ALLOWED = new Set();
// main.js 是暫時橋接，可以讀寫 window
const BRIDGE_FILES = new Set(['main.js']);

// 瀏覽器內建與 CDN 載入的全域名稱 (Node 沒有的部分)；其他沒宣告的名稱視為漏匯入
const BROWSER_GLOBALS = new Set([
    'window', 'document', 'localStorage', 'sessionStorage', 'location', 'history', 'alert', 'confirm', 'prompt',
    'Blob', 'FileReader', 'CSS', 'requestAnimationFrame', 'getComputedStyle', 'HTMLElement', 'Element', 'Node', 'Image',
    'jsyaml', // js-yaml CDN (7f 之前)
    'google'  // Google 登入 (gsi) CDN
]);

// 遞迴列出 src 下所有 .js (以 / 分隔的相對路徑，例如 views/trip/trip.js)
function listJs(dir, prefix = '') {
    let out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) out = out.concat(listJs(path.join(dir, e.name), prefix + e.name + '/'));
        else if (e.name.endsWith('.js')) out.push(prefix + e.name);
    }
    return out;
}
const files = listJs(srcDir).sort();
const problems = [];
const info = {};

function walk(node, visit, parent = null, key = null) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(n => walk(n, visit, parent, key)); return; }
    if (typeof node.type === 'string') visit(node, parent, key);
    for (const k of Object.keys(node)) {
        if (k === 'loc' || k === 'range' || k === 'start' || k === 'end') continue;
        const v = node[k];
        if (v && typeof v === 'object') walk(v, visit, node, k);
    }
}

function patternNames(p, out) {
    if (!p) return;
    switch (p.type) {
        case 'Identifier': out.add(p.name); break;
        case 'ObjectPattern': p.properties.forEach(x => patternNames(x.type === 'RestElement' ? x.argument : x.value, out)); break;
        case 'ArrayPattern': p.elements.forEach(x => patternNames(x, out)); break;
        case 'AssignmentPattern': patternNames(p.left, out); break;
        case 'RestElement': patternNames(p.argument, out); break;
        default: break;
    }
}

for (const f of files) {
    const text = fs.readFileSync(path.join(srcDir, f), 'utf8');
    const r = parseSync(f, text, { sourceType: 'module' });
    if (r.errors && r.errors.length) {
        problems.push(`src/${f}: 語法錯誤：${r.errors[0].message}`);
        continue;
    }
    const body = r.program.body;
    const isModule = body.some(n => /^(Import|Export)/.test(n.type));
    const imports = []; // { from, names:[{imported, local}], bare }
    const exports = new Set();
    for (const n of body) {
        if (n.type === 'ImportDeclaration') {
            imports.push({
                from: n.source.value,
                specs: n.specifiers.map(s => ({
                    imported: s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*',
                    local: s.local.name
                }))
            });
        } else if (n.type === 'ExportNamedDeclaration') {
            if (n.declaration) {
                const d = n.declaration;
                if (d.type === 'VariableDeclaration') d.declarations.forEach(x => { const s = new Set(); patternNames(x.id, s); s.forEach(v => exports.add(v)); });
                else if (d.id) exports.add(d.id.name);
            }
            n.specifiers.forEach(s => exports.add(s.exported.name ?? s.exported.value));
        } else if (n.type === 'ExportDefaultDeclaration') {
            exports.add('default');
        }
    }
    info[f] = { text, ast: r.program, isModule, imports, exports };
}

// 1. 匯入檢查
for (const [f, m] of Object.entries(info)) {
    for (const imp of m.imports) {
        if (!imp.from.startsWith('.')) continue; // 套件匯入 (例如 js-yaml)
        const target = path.relative(srcDir, path.resolve(srcDir, path.dirname(f), imp.from)).split(path.sep).join('/');
        if (!info[target]) {
            problems.push(`src/${f}: 找不到匯入的檔案 ${imp.from}`);
            continue;
        }
        if (!info[target].isModule) { problems.push(`src/${f}: ${imp.from} 還不是 ES 模組 (沒有 export)，不能匯入`); continue; }
        for (const s of imp.specs) {
            if (s.imported === '*') continue;
            if (!info[target].exports.has(s.imported)) problems.push(`src/${f}: ${imp.from} 沒有 export ${s.imported}`);
        }
    }
}

// 4. 分層規則：畫面 (views、ui) -> 狀態和對外連線 (services) -> 純資料 (data)，下層不得匯入上層
//    data 不得匯入 services/ui/views；services 不得匯入 ui/views。
// 搬家時還沒拆乾淨的既有違規 (只能減少，不能新增)；第 9 步改成單一修改入口時一起清掉
const LAYER_BASELINE = new Set([
    'services/auth.js -> ui/toast.js',
    'services/auth.js -> ui/account-menu.js',
    'services/auth.js -> views/trip/trip.js',
    'services/drive.js -> ui/toast.js',
    'services/drive.js -> views/library.js',
]);
const layerKnown = [];
const LAYER_RANK = { data: 0, services: 1, ui: 2, views: 2 };
const layerOf = (rel) => { const top = rel.split('/')[0]; return Object.hasOwn(LAYER_RANK, top) && rel.includes('/') ? top : null; };
for (const [f, m] of Object.entries(info)) {
    const from = layerOf(f);
    if (!from) continue;
    for (const imp of m.imports) {
        if (!imp.from.startsWith('.')) continue;
        const target = path.relative(srcDir, path.resolve(srcDir, path.dirname(f), imp.from)).split(path.sep).join('/');
        const to = layerOf(target);
        if (to && LAYER_RANK[to] > LAYER_RANK[from]) {
            const key = `${f} -> ${target}`;
            if (LAYER_BASELINE.has(key)) layerKnown.push(key);
            else problems.push(`src/${f}: 分層規則：${from} 不得匯入 ${to} (${imp.from})`);
        }
    }
}
for (const key of LAYER_BASELINE) {
    if (!layerKnown.includes(key)) problems.push(`分層規則的已知例外 ${key} 已不存在，請從 LAYER_BASELINE 刪除`);
}

// 所有模組 export 的名稱 (名稱 -> 來源檔)
const exportedBy = new Map();
for (const [f, m] of Object.entries(info)) {
    if (!m.isModule) continue;
    for (const name of m.exports) {
        if (name === 'default') continue;
        if (!exportedBy.has(name)) exportedBy.set(name, []);
        exportedBy.get(name).push(f);
    }
}

// 2 + 3. 裸名稱與 window.X
for (const [f, m] of Object.entries(info)) {
    if (!m.isModule || BRIDGE_FILES.has(f)) continue;
    const used = new Map(); // 名稱 -> 第一次出現的行
    const declared = new Set();
    const lineOf = (node) => (node.start === undefined ? 0 : m.text.slice(0, node.start).split('\n').length);
    walk(m.ast, (node, parent, key) => {
        switch (node.type) {
            case 'Identifier': {
                if (parent && parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return;
                if (parent && (parent.type === 'Property' || parent.type === 'PropertyDefinition' || parent.type === 'MethodDefinition') && key === 'key' && !parent.computed) return;
                if (parent && (parent.type === 'ImportSpecifier' || parent.type === 'ExportSpecifier' || parent.type === 'LabeledStatement')) return;
                if (!used.has(node.name)) used.set(node.name, lineOf(node));
                break;
            }
            case 'VariableDeclarator': patternNames(node.id, declared); break;
            case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression':
                if (node.id) declared.add(node.id.name);
                node.params.forEach(p => patternNames(p, declared));
                break;
            case 'ClassDeclaration': case 'ClassExpression': if (node.id) declared.add(node.id.name); break;
            case 'CatchClause': patternNames(node.param, declared); break;
            case 'ImportDeclaration': node.specifiers.forEach(s => declared.add(s.local.name)); break;
            case 'MemberExpression': {
                if (node.object.type === 'Identifier' && (node.object.name === 'window' || node.object.name === 'globalThis') && !node.computed && node.property.type === 'Identifier') {
                    const n = node.property.name;
                    if (exportedBy.has(n) && !WINDOW_ALLOWED.has(n)) problems.push(`src/${f}:${lineOf(node)}: 用 ${node.object.name}.${n} 取用模組匯出的名稱，請改成直接匯入`);
                }
                break;
            }
            default: break;
        }
    });
    for (const [name, line] of used) {
        if (declared.has(name)) continue;
        if (exportedBy.has(name)) problems.push(`src/${f}:${line}: 用到 ${name}（由 ${exportedBy.get(name).join('、')} 匯出）但沒有匯入`);
        else if (!(name in globalThis) && !BROWSER_GLOBALS.has(name)) problems.push(`src/${f}:${line}: 找不到 ${name} 的宣告或匯入 (不是瀏覽器內建或 CDN 全域)`);
    }
}

const moduleCount = Object.values(info).filter(m => m.isModule).length;
console.log(`檢查 ${files.length} 個 src 檔：${moduleCount} 個 ES 模組，${files.length - moduleCount} 個尚未轉換的經典腳本。`);
if (problems.length) {
    console.error('\n❌ 模組檢查未通過：');
    problems.forEach(p => console.error('   ' + p));
    process.exit(1);
}
console.log(`✅ [PASS] 分層規則：data 沒有匯入上層；services 匯入 ui/views 只有已知的 ${layerKnown.length} 個例外`);
console.log('✅ [PASS] 匯入的名稱都有 export，沒有未匯入的裸名稱');
