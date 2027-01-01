// 用和網站相同的 js-yaml 4.1.0 測試 YAML 讀寫 (package.json 鎖定版本)
import jsyaml from 'js-yaml';
import assert from 'assert';
import fs from 'fs';
import { createRequire } from 'module';

const { voyaSafe } = await import('../src/ui/html.js');
const { voyaYaml } = await import('../src/data/yaml.js');

const require = createRequire(import.meta.url);
const yamlVersion = require('js-yaml/package.json').version;

console.log(`🔍 測試 yaml-utils.js (js-yaml ${yamlVersion})...\n`);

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

const trip = (startDate, lastUpdated = '"2026-12-06"') => `version: 1
meta:
  title: Trip
  start_date: ${startDate}
  last_updated: ${lastUpdated}
days:
  - day_title: D1
    timeline:
      - type: activity
        title: A
        start_time: "09:00"
        end_time: "10:00"
      - type: activity
        title: B
        duration: 60
`;

test('測試用的 js-yaml 是 4.1.0 (和網站 CDN 相同)', () => {
    assert.strictEqual(yamlVersion, '4.1.0');
});

test('js-yaml 4.1.0 預設 schema 會把沒引號的日期讀成 Date (確認要避開的行為存在)', () => {
    assert.ok(jsyaml.load('d: 2026-12-06').d instanceof Date);
});

test('start_date 沒加引號和加引號，讀進來都是同一個 YYYY-MM-DD 文字', () => {
    const bare = voyaYaml.parseYamlOrJson(trip('2027-03-20'));
    const quoted = voyaYaml.parseYamlOrJson(trip('"2027-03-20"'));
    assert.strictEqual(bare.meta.start_date, '2027-03-20');
    assert.strictEqual(typeof bare.meta.start_date, 'string');
    assert.deepStrictEqual(bare, quoted);
});

test('last_updated 沒加引號也是文字，不轉成 Date', () => {
    const bare = voyaYaml.parseYamlOrJson(trip('"2027-03-20"', '2026-12-06'));
    assert.strictEqual(bare.meta.last_updated, '2026-12-06');
});

test('沒加引號的日期讀進來後可以通過開檔檢查', () => {
    assert.strictEqual(voyaSafe.validateItineraryData(voyaYaml.parseYamlOrJson(trip('2027-03-20'))), '');
});

test('有時間的 timestamp 也是文字，不轉成 Date', () => {
    const data = voyaYaml.parseYamlOrJson('meta:\n  title: T\n  last_updated: 2026-12-06T10:30:00Z\ndays: []\n');
    assert.strictEqual(data.meta.last_updated, '2026-12-06T10:30:00Z');
});

test('存回去再讀，內容不變 (日期仍是同一個文字，寫出時有引號)', () => {
    const first = voyaYaml.parseYamlOrJson(trip('2027-03-20'));
    const dumped = voyaYaml.dumpYaml(first);
    assert.ok(/start_date: "2027-03-20"/.test(dumped), dumped);
    const second = voyaYaml.parseYamlOrJson(dumped);
    assert.deepStrictEqual(second, first);
    assert.strictEqual(typeof second.meta.start_date, 'string');
});

test('不認得的欄位讀進來存回去原樣保留', () => {
    const first = voyaYaml.parseYamlOrJson(trip('2027-03-20') + '');
    first.future = { a: [1, 2] };
    first.meta.extra = 'x';
    first.days[0].timeline[0].cost = 120;
    const second = voyaYaml.parseYamlOrJson(voyaYaml.dumpYaml(first));
    assert.deepStrictEqual(second, first);
    assert.strictEqual(voyaSafe.validateItineraryData(second), '');
});
test('時間 10:00 和數字照 js-yaml 4 的規則讀 (不受日期處理影響)', () => {
    const data = voyaYaml.parseYamlOrJson('a: 10:00\nb: 3\nc: "x"\n');
    assert.deepStrictEqual(data, { a: '10:00', b: 3, c: 'x' });
});

test('受版控的範本 itinerary.yaml 讀進來可以通過開檔檢查，存回去再讀不變', () => {
    const text = fs.readFileSync(new URL('../public/templates/itinerary.yaml', import.meta.url), 'utf-8');
    const data = voyaYaml.parseYamlOrJson(text);
    assert.strictEqual(voyaSafe.validateItineraryData(data), '');
    assert.deepStrictEqual(voyaYaml.parseYamlOrJson(voyaYaml.dumpYaml(data)), data);
});

test('含引號、角括號、& 的文字存回去再讀不變', () => {
    const data = { meta: { title: `Tom's "Trip" <1> & A&amp;B` }, days: [{ day_title: '5 < 6', timeline: [] }] };
    assert.deepStrictEqual(voyaYaml.parseYamlOrJson(voyaYaml.dumpYaml(data)), data);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}
