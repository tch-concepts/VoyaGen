import '../src/url-parser.js';
import assert from 'assert';

const { normalizeDataUrl, voyaUrl } = globalThis;
const ID = '1ABC123xyz_456-789';
const DIRECT = `https://docs.google.com/uc?export=download&id=${ID}`;

console.log('🔍 測試網址辨識 (normalizeDataUrl、driveFileIdFromUrl)...\n');

let passed = 0;
let failed = 0;
function check(name, fn) {
    try { fn(); console.log(`✅ [PASS] ${name}`); passed++; }
    catch (e) { console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`); failed++; }
}

// 1. 現在支援的寫法：結果和改版前相同
const supported = [
    ['Drive 檔案頁 /file/d/ID/view', `https://drive.google.com/file/d/${ID}/view?usp=sharing`, DIRECT, ID],
    ['Drive 檔案頁 /file/d/ID (沒有後綴)', `https://drive.google.com/file/d/${ID}`, DIRECT, ID],
    ['Drive 檔案頁 /file/d/ID/edit#hash', `https://drive.google.com/file/d/${ID}/edit#heading`, DIRECT, ID],
    ['Docs 檔案頁 /file/d/ID/edit', `https://docs.google.com/file/d/${ID}/edit`, DIRECT, ID],
    ['Drive open?id=ID', `https://drive.google.com/open?id=${ID}&authuser=0`, DIRECT, ID],
    ['Docs open?id=ID', `https://docs.google.com/open?id=${ID}`, DIRECT, ID],
    ['Drive uc?export=download&id=ID', `https://drive.google.com/uc?export=download&id=${ID}`, DIRECT, ID],
    ['Docs uc?export=download&id=ID (App 產生的分享網址)', DIRECT, DIRECT, ID],
    ['lh3.googleusercontent.com/d/ID', `https://lh3.googleusercontent.com/d/${ID}`, DIRECT, ID],
    ['http:// 的 Drive 連結 (轉成 https)', `http://drive.google.com/file/d/${ID}/view`, DIRECT, ID],
    ['沒寫 https:// 的 Drive 連結', `drive.google.com/file/d/${ID}/view`, DIRECT, ID],
    ['網站名稱大寫', `https://DRIVE.Google.com/file/d/${ID}/view`, DIRECT, ID],
    ['前後空白', `  https://drive.google.com/file/d/${ID}/view  `, DIRECT, ID],
    ['GitHub 檔案頁', 'https://github.com/user/my-repo/blob/main/templates/thailand/itinerary.json',
        'https://raw.githubusercontent.com/user/my-repo/main/templates/thailand/itinerary.json', null],
    ['www.github.com 檔案頁', 'https://www.github.com/user/repo/blob/dev/a.yaml',
        'https://raw.githubusercontent.com/user/repo/dev/a.yaml', null],
    ['GitHub 檔案頁帶 ?raw=true', 'https://github.com/u/r/blob/main/a.yaml?raw=true',
        'https://raw.githubusercontent.com/u/r/main/a.yaml?raw=true', null],
    ['原始檔網址照原樣', 'https://raw.githubusercontent.com/user/my-repo/main/data.json',
        'https://raw.githubusercontent.com/user/my-repo/main/data.json', null],
    ['一般 https 行程檔照原樣', 'https://example.com/trips/a.yaml', 'https://example.com/trips/a.yaml', null],
    ['相對路徑照原樣 (預設範本)', 'templates/itinerary.json', 'templates/itinerary.json', null],
    ['相對路徑 .yaml 照原樣', 'templates/itinerary.yaml', 'templates/itinerary.yaml', null],
];
for (const [name, input, normalized, id] of supported) {
    check(`支援：${name}`, () => {
        assert.strictEqual(normalizeDataUrl(input), normalized);
        assert.strictEqual(voyaUrl.driveFileIdFromUrl(normalizeDataUrl(input)), id);
    });
}

// 2. 舊的分享連結：?data= 後面是 App 產生的直連網址 (有編碼)
check('舊分享連結 ?data=(編碼過的直連網址) 照舊能開', () => {
    const shared = `https://tch-concepts.github.io/VoyaGen/?data=${encodeURIComponent(DIRECT)}`;
    const data = new URL(shared).searchParams.get('data');
    assert.strictEqual(voyaUrl.driveFileIdFromUrl(normalizeDataUrl(data)), ID);
});

// 3. 長得像但不是：一律照原樣，不當成 Drive 或 GitHub
const lookalikes = [
    `https://drive.google.com.example.com/file/d/${ID}/view`,
    `https://example.com/drive.google.com/file/d/${ID}/view`,
    `https://example.com/?u=https://drive.google.com/file/d/${ID}/view`,
    `https://example.com/a.yaml?src=${encodeURIComponent(DIRECT)}`,
    `https://example.com/a.yaml#https://drive.google.com/file/d/${ID}`,
    `https://drive.google.com@example.com/file/d/${ID}/view`,
    `https://user:pass@drive.google.com/file/d/${ID}/view`,
    `https://mydrive.google.com/file/d/${ID}/view`,
    `https://evil-drive.google.com.attacker.net/uc?export=download&id=${ID}`,
    `https://example.com/lh3.googleusercontent.com/d/${ID}`,
    `https://lh3.googleusercontent.com.example.com/d/${ID}`,
    `https://docs.google.com.evil/uc?export=download&id=${ID}`,
    `https://notgithub.com/u/r/blob/main/a.yaml`,
    `https://github.com.example.com/u/r/blob/main/a.yaml`,
    `https://example.com/github.com/u/r/blob/main/a.yaml`,
    `https://example.com/?next=https://github.com/u/r/blob/main/a.yaml`,
    `https://github.com@example.com/u/r/blob/main/a.yaml`,
    `https://gist.github.com/u/r/blob/main/a.yaml`,
    `ftp://drive.google.com/file/d/${ID}/view`,
    `javascript:alert(1)//drive.google.com/file/d/${ID}`,
    `data:text/plain,https://drive.google.com/file/d/${ID}`,
];
for (const input of lookalikes) {
    check(`不認成 Drive／GitHub：${input.slice(0, 70)}`, () => {
        assert.strictEqual(normalizeDataUrl(input), input);
        assert.strictEqual(voyaUrl.driveFileIdFromUrl(input), null);
        assert.strictEqual(voyaUrl.githubRawUrl(input), null);
    });
}

// 4. Drive 網站但不是檔案網址：照原樣
const driveNonFile = [
    'https://drive.google.com/drive/folders/1FolderId',
    'https://drive.google.com/',
    'https://docs.google.com/document/d/1DocId/edit',
    `https://drive.google.com/uc?id=${ID}`,           // 沒有 export=download
    'https://drive.google.com/open',                 // 沒有 id
    'https://drive.google.com/file/d/',              // 沒有 ID
    'https://github.com/u/r',                         // 不是檔案頁
    'https://github.com/u/r/tree/main/dir',
    'https://github.com/u/r/blob/main',              // 沒有檔案路徑
];
for (const input of driveNonFile) {
    check(`Drive／GitHub 但不是檔案網址：${input}`, () => {
        assert.strictEqual(normalizeDataUrl(input), input);
        assert.strictEqual(voyaUrl.driveFileIdFromUrl(input), null);
    });
}

// 5. 解析不了或不是文字：不丟錯
for (const input of ['', '   ', 'https://', 'http://[::1', '%%%', 'not a url', null, undefined, 123, {}]) {
    check(`解析不了不丟錯：${String(input)}`, () => {
        assert.doesNotThrow(() => normalizeDataUrl(input));
        assert.strictEqual(voyaUrl.driveFileIdFromUrl(input), null);
        assert.strictEqual(voyaUrl.githubRawUrl(input), null);
    });
}

// 6. ID 只取允許的字元 (和改版前相同：遇到其他字元就停)
check('ID 只取 [A-Za-z0-9_-] 的開頭', () => {
    assert.strictEqual(voyaUrl.driveFileIdFromUrl(`https://drive.google.com/file/d/${ID}%20x/view`), ID);
    assert.strictEqual(voyaUrl.driveFileIdFromUrl('https://drive.google.com/file/d/%20/view'), null);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試失敗`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
