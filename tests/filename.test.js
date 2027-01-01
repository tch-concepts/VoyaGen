// 雲端硬碟檔名規則 (data/filename.js)：日期 + 空格 + 名稱 + .yaml，符號換 -，同名加 (2)、(3)。
import assert from 'assert';

const F = await import('../src/data/filename.js');

console.log('🔍 測試雲端硬碟檔名規則...\n');

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        console.log(`✅ [PASS] ${name}`);
        passed++;
    } catch (e) {
        console.error(`❌ [FAIL] ${name}\n   ${e.message}\n`);
        failed++;
    }
}

test('範例：日期 + 路線，emoji 和符號換成 -，連續的只留一個', () => {
    const meta = { title: '2026 日本京都大阪 5天4夜深度之旅', route: '桃園 ✈️ 關西空港 🚃 京都 🚃 大阪', start_date: '2026-03-20' };
    assert.strictEqual(F.buildFileName(meta), '2026-03-20 桃園-關西空港-京都-大阪.yaml');
});

test('清理：✈ 🚃 ➔、不能當檔名的字元 / \\ ? : * " < > | 都換成 -', () => {
    assert.strictEqual(F.sanitizeName('A ✈ B 🚃 C ➔ D'), 'A-B-C-D');
    assert.strictEqual(F.sanitizeName('a/b\\c?d:e*f"g<h>i|j'), 'a-b-c-d-e-f-g-h-i-j');
    assert.strictEqual(F.sanitizeName('桃園✈關西'), '桃園-關西');
    assert.strictEqual(F.sanitizeName('東京（2027）！'), '東京-2027');
    assert.strictEqual(F.sanitizeName('Tokyo  Trip -- 2027'), 'Tokyo-Trip-2027');
});

test('清理：中文、英文、數字保留；頭尾的 - 去掉', () => {
    assert.strictEqual(F.sanitizeName('Kyoto 京都 2027'), 'Kyoto-京都-2027');
    assert.strictEqual(F.sanitizeName('✈️ 日本 ✈️'), '日本');
    assert.strictEqual(F.sanitizeName('---abc---'), 'abc');
});

test('名稱只有符號：只用日期', () => {
    assert.strictEqual(F.buildFileName({ title: '✈️🚃', start_date: '2027-01-05' }), '2027-01-05.yaml');
    assert.strictEqual(F.buildFileName({ title: '', start_date: '2027-01-05' }), '2027-01-05.yaml');
});

test('沒有 route：用 title', () => {
    assert.strictEqual(F.buildFileName({ title: '京都 五日遊', start_date: '2027-03-01' }), '2027-03-01 京都-五日遊.yaml');
    assert.strictEqual(F.buildFileName({ title: 'T', route: '   ', start_date: '2027-03-01' }), '2027-03-01 T.yaml');
});

test('沒有 start_date：用檔案建立日期 (本機日期)，新建時用今天', () => {
    const created = new Date(2026, 11, 31, 23, 30).toISOString(); // 本機 2026-12-31
    assert.strictEqual(F.buildFileName({ title: 'T' }, { createdTime: created, today: '2027-01-01' }), '2026-12-31 T.yaml');
    assert.strictEqual(F.buildFileName({ title: 'T' }, { today: '2027-01-01' }), '2027-01-01 T.yaml');
    assert.strictEqual(F.buildFileName({ title: 'T' }, { createdTime: 'bad', today: '2027-01-01' }), '2027-01-01 T.yaml');
});

test('跨年：日期照 start_date 的年份', () => {
    assert.strictEqual(F.buildFileName({ title: 'T', route: '東京', start_date: '2026-12-30' }), '2026-12-30 東京.yaml');
    assert.strictEqual(F.buildFileName({ title: 'T', route: '東京', start_date: '2027-01-01' }), '2027-01-01 東京.yaml');
});

test('start_date 不合法 (不是真實日期) 當作沒有', () => {
    assert.strictEqual(F.buildFileName({ title: 'T', start_date: '2027-02-30' }, { today: '2027-01-01' }), '2027-01-01 T.yaml');
});

test('同名加編號：(2)、(3)，不重複為止', () => {
    const base = '2027-03-01 東京.yaml';
    assert.strictEqual(F.uniqueFileName(base, []), base);
    assert.strictEqual(F.uniqueFileName(base, [base]), '2027-03-01 東京 (2).yaml');
    assert.strictEqual(F.uniqueFileName(base, [base, '2027-03-01 東京 (2).yaml']), '2027-03-01 東京 (3).yaml');
    assert.strictEqual(F.uniqueFileName(base, [base, '2027-03-01 東京 (3).yaml']), '2027-03-01 東京 (2).yaml');
    assert.strictEqual(F.uniqueFileName(base, ['2027-03-01 東京 x.yaml']), base);
});

test('檔名來源判斷：只有出發日期、路線 (沒有路線是標題) 改了才不同', () => {
    const a = { title: 'T', route: 'R', start_date: '2027-03-01' };
    assert.strictEqual(F.nameKeyOf(a), F.nameKeyOf({ ...a, subtitle: 'x', theme: 'city' }));
    assert.strictEqual(F.nameKeyOf(a), F.nameKeyOf({ ...a, title: 'other' })); // 有路線時標題不影響檔名
    assert.notStrictEqual(F.nameKeyOf(a), F.nameKeyOf({ ...a, route: 'R2' }));
    assert.notStrictEqual(F.nameKeyOf(a), F.nameKeyOf({ ...a, start_date: '2027-03-02' }));
    const noRoute = { title: 'T', start_date: '2027-03-01' };
    assert.notStrictEqual(F.nameKeyOf(noRoute), F.nameKeyOf({ ...noRoute, title: 'T2' }));
    assert.notStrictEqual(F.nameKeyOf(noRoute), F.nameKeyOf({ ...noRoute, start_date: undefined }));
});

test('appProperties：標題放得進 124 位元組 (鍵 + 值)，不切斷字元', () => {
    const long = '很長的標題'.repeat(30);
    const props = F.buildAppProperties({ title: long, route: 'R' });
    assert.ok(new TextEncoder().encode('title').length + new TextEncoder().encode(props.title).length <= 124);
    assert.ok(long.startsWith(props.title) && props.title.length > 10);
    assert.ok(!props.title.includes('\uFFFD'));
    assert.strictEqual(F.buildAppProperties({ title: '短' }).title, '短');
    assert.ok(new TextEncoder().encode('nameKey' + props.nameKey).length <= 124);
    assert.strictEqual(props.nameKey, F.shortHash(F.nameKeyOf({ title: long, route: 'R' })));
});

test('行程庫卡片標題：有 appProperties.title 用它，沒有退回檔名 (去掉副檔名)', () => {
    assert.strictEqual(F.displayTitleOf({ name: '2027-03-01 東京.yaml', appProperties: { title: '東京五日遊' } }), '東京五日遊');
    assert.strictEqual(F.displayTitleOf({ name: '2027-03-01 東京.yaml' }), '2027-03-01 東京');
    assert.strictEqual(F.displayTitleOf({ name: 'old.json', appProperties: { title: '  ' } }), 'old');
    assert.strictEqual(F.displayTitleOf({ name: 'a.yml', appProperties: {} }), 'a');
});

test('名稱超過 80 字：名稱截到 80 字 (不切斷字元、尾端不留 -)，日期與副檔名不截', () => {
    const long = '京'.repeat(100);
    const name = F.buildFileName({ title: 'T', route: long, start_date: '2027-03-01' });
    assert.strictEqual(name, `2027-03-01 ${'京'.repeat(80)}.yaml`);
    const emoji = F.buildFileName({ title: '𠀀'.repeat(90), start_date: '2027-03-01' });
    assert.strictEqual(emoji, `2027-03-01 ${'𠀀'.repeat(80)}.yaml`);
    const cut = F.buildFileName({ title: `${'a'.repeat(79)} bcd`, start_date: '2027-03-01' });
    assert.strictEqual(cut, `2027-03-01 ${'a'.repeat(79)}.yaml`, '第 80 字剛好是 -，截後去掉');
    assert.strictEqual(F.buildFileName({ title: 'b'.repeat(80), start_date: '2027-03-01' }), `2027-03-01 ${'b'.repeat(80)}.yaml`);
});
if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
