// 存檔到 Drive 時的檔名與 appProperties：新建用規則產生檔名 (含同名加編號)，
// 更新時只有出發日期、路線 (沒有路線是標題) 改了才送 name，標題存在 appProperties.title。
import assert from 'assert';

function setGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const store = {};
setGlobal('window', globalThis);
setGlobal('localStorage', { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } });
setGlobal('document', { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, remove() {} }) });
setGlobal('location', { origin: 'http://localhost', pathname: '/index.html', search: '' });
setGlobal('addEventListener', () => {});
setGlobal('setInterval', () => 0);
setGlobal('confirm', () => true);
setGlobal('alert', () => {});

const { voyaAuth } = await import('../src/services/auth.js');
const { voyaSession } = await import('../src/services/store.js');
const { voyaDrive } = await import('../src/services/drive.js');

Object.assign(voyaAuth, { getAccessToken: () => 'tokA', isLoggedIn: () => true, toastLoginNeeded() {} });

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
let existingNames = [];
let fileMeta = {};
let uploads = [];
let infoGets = 0;
let listUrl = '';
setGlobal('fetch', async (url, opt = {}) => {
    url = decodeURIComponent(String(url));
    const method = (opt.method || 'GET').toUpperCase();
    if (url.includes('/upload/drive/v3/files')) {
        const body = String(opt.body);
        const json = body.split('\r\n\r\n')[1].split('\r\n--')[0];
        uploads.push({ method, url, metadata: JSON.parse(json) });
        return res(200, { id: url.includes('/files/FILE1') ? 'FILE1' : 'NEWFILE1', name: 'n' });
    }
    if (url.includes('fields=files(id,name,mimeType')) { listUrl = url; return res(200, { files: [{ id: 'ABCDE12345', name: '2027-03-20 東京.yaml', mimeType: 'text/yaml', modifiedTime: '2027-01-01T00:00:00Z', appProperties: { title: '東京之旅' } }] }); }
    if (url.includes('/drive/v3/files?q=') && url.includes('name contains')) return res(200, { files: existingNames.map((name, i) => ({ id: `X${i}`, name })) });
    if (url.includes('/drive/v3/files?q=')) return res(200, { files: [{ id: 'FOLDER1', createdTime: '2026-01-01T00:00:00Z' }] });
    if (url.includes('/FOLDER1/permissions')) return res(200, { permissions: [] });
    if (/\/drive\/v3\/files\/FILE1\?fields=/.test(url)) { infoGets++; return res(200, fileMeta); }
    return res(404, {});
});

console.log('🔍 測試存檔時的檔名與 appProperties...\n');

let passed = 0;
let failed = 0;
async function test(name, fn) {
    try {
        uploads = [];
        await fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

const trip = (meta = {}) => ({ version: 1, meta: { title: '東京之旅', start_date: '2027-03-20', ...meta }, days: [{ day_title: 'D', timeline: [] }] });

await test('新建：日期 + 路線 + .yaml，標題放 appProperties.title，有 parents', async () => {
    existingNames = [];
    await voyaDrive.saveItineraryToDrive(trip({ route: '桃園 ✈️ 東京' }));
    const m = uploads[0].metadata;
    assert.strictEqual(uploads[0].method, 'POST');
    assert.strictEqual(m.name, '2027-03-20 桃園-東京.yaml');
    assert.strictEqual(m.appProperties.title, '東京之旅');
    assert.deepStrictEqual(m.parents, ['FOLDER1']);
});

await test('新建：同資料夾已有同名，加 (2)、(3)', async () => {
    existingNames = ['2027-03-20 東京之旅.yaml'];
    await voyaDrive.saveItineraryToDrive(trip());
    assert.strictEqual(uploads[0].metadata.name, '2027-03-20 東京之旅 (2).yaml');
    existingNames = ['2027-03-20 東京之旅.yaml', '2027-03-20 東京之旅 (2).yaml'];
    await voyaDrive.saveItineraryToDrive(trip());
    assert.strictEqual(uploads[1].metadata.name, '2027-03-20 東京之旅 (3).yaml');
});

await test('新建：沒有 start_date 用今天，沒有 route 用標題', async () => {
    existingNames = [];
    const t = trip(); delete t.meta.start_date;
    await voyaDrive.saveItineraryToDrive(t);
    const today = new Date();
    const text = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    assert.strictEqual(uploads[0].metadata.name, `${text} 東京之旅.yaml`);
});

// 更新既有檔案：FILE1 是目前可編輯的檔案
voyaSession.setWritable('FILE1', 'tokA');

await test('更新：日期與路線沒變，不送 name；標題變了 appProperties.title 跟著變', async () => {
    const data = trip({ route: '東京' });
    fileMeta = { id: 'FILE1', createdTime: '2026-05-01T00:00:00Z', parents: ['FOLDER1'], appProperties: { nameKey: (await import('../src/data/filename.js')).shortHash('2027-03-20|東京') } };
    await voyaDrive.saveItineraryToDrive(data, 'FILE1');
    assert.strictEqual(uploads[0].method, 'PATCH');
    assert.ok(!('name' in uploads[0].metadata));
    assert.strictEqual(uploads[0].metadata.appProperties.title, '東京之旅');
    data.meta.title = '新標題';
    await voyaDrive.saveItineraryToDrive(data, 'FILE1');
    assert.ok(!('name' in uploads[1].metadata), '有路線時，標題改了不改檔名');
    assert.strictEqual(uploads[1].metadata.appProperties.title, '新標題');
    assert.strictEqual(infoGets, 1, '檔案資訊只查一次');
});

await test('更新：出發日期或路線改了才送新檔名 (同名時加編號，不算自己)', async () => {
    existingNames = ['2027-04-01 京都.yaml'];
    const data = trip({ route: '京都', start_date: '2027-04-01' });
    await voyaDrive.saveItineraryToDrive(data, 'FILE1');
    assert.strictEqual(uploads[0].metadata.name, '2027-04-01 京都 (2).yaml');
    await voyaDrive.saveItineraryToDrive(data, 'FILE1');
    assert.ok(!('name' in uploads[1].metadata), '改名後再存，不再送 name');
});

await test('更新：沒有上次的記錄 (舊檔) 時改一次檔名；沒有 start_date 用檔案建立日期', async () => {
    voyaSession.setWritable(null);
    voyaSession.setWritable('FILE1', 'tokA');
    await voyaDrive.resetDriveSession();
    existingNames = [];
    fileMeta = { id: 'FILE1', createdTime: new Date(2026, 4, 1, 12).toISOString(), parents: ['FOLDER1'], appProperties: {} };
    const t = trip({ route: '大阪' }); delete t.meta.start_date;
    await voyaDrive.saveItineraryToDrive(t, 'FILE1');
    assert.strictEqual(uploads[0].metadata.name, '2026-05-01 大阪.yaml');
});

await test('行程庫清單多取 appProperties，卡片標題用 appProperties.title', async () => {
    const files = await voyaDrive.listItineraries();
    assert.ok(listUrl.includes('appProperties'), listUrl);
    assert.strictEqual(files.length, 1);
    const { displayTitleOf } = await import('../src/data/filename.js');
    assert.strictEqual(displayTitleOf(files[0]), '東京之旅');
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
