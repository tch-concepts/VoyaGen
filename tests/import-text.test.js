// 匯入：從貼上的文字找出 YAML、解析、檢查，錯誤訊息代入行號與欄位。
import assert from 'assert';

const { extractYaml, lineOfPath, parseImport } = await import('../src/data/import-text.js');
const { AI_PROMPT } = await import('../src/data/ai-prompt.js');

console.log('🔍 測試匯入的文字處理...\n');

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

const YAML_TEXT = `version: 1
meta:
  title: "東京之旅"
  start_date: 2027-03-20
days:
  - day_title: "第一天"
    timeline:
      - type: activity
        title: "淺草寺"
        start_time: "09:00"
        end_time: "10:30"
      - type: transfer
        title: "搭車"
        duration: 30`;

const JSON_TEXT = JSON.stringify({ version: 1, meta: { title: 'T' }, days: [{ day_title: 'D', timeline: [{ type: 'activity', title: 'A', duration: 0 }] }] }, null, 2);

test('純 YAML：原樣通過，日期不轉型', () => {
    const r = parseImport(YAML_TEXT);
    assert.strictEqual(r.error, undefined);
    assert.strictEqual(r.data.meta.start_date, '2027-03-20');
    assert.strictEqual(r.data.days[0].timeline.length, 2);
});

test('前後有說明文字：去掉說明，只留 YAML', () => {
    const pasted = `好的，以下是整理後的行程：\n\n${YAML_TEXT}\n\n以上就是完整的行程，祝旅途愉快！`;
    const { text, startLine } = extractYaml(pasted);
    assert.strictEqual(text, YAML_TEXT);
    assert.strictEqual(startLine, 3);
    assert.strictEqual(parseImport(pasted).error, undefined);
});

test('有 ``` 標記 (含 yaml 標記)：取標記裡面的內容', () => {
    const fenced = `說明文字\n\`\`\`yaml\n${YAML_TEXT}\n\`\`\`\n後面還有說明`;
    const { text, startLine } = extractYaml(fenced);
    assert.strictEqual(text, YAML_TEXT);
    assert.strictEqual(startLine, 3);
    assert.strictEqual(parseImport(fenced).error, undefined);
    assert.strictEqual(parseImport(`\`\`\`\n${YAML_TEXT}\n\`\`\``).error, undefined);
});

test('``` 標記沒有結尾：取到最後', () => {
    assert.strictEqual(parseImport(`\`\`\`yaml\n${YAML_TEXT}`).error, undefined);
});

test('多個 ``` 區塊：取看起來像行程的那一個', () => {
    const pasted = `\`\`\`\n不是行程\n\`\`\`\n\n\`\`\`yaml\n${YAML_TEXT}\n\`\`\``;
    assert.strictEqual(extractYaml(pasted).text, YAML_TEXT);
});

test('JSON：可以匯入；前後有說明也行', () => {
    assert.strictEqual(parseImport(JSON_TEXT).error, undefined);
    assert.strictEqual(parseImport(`這是 JSON：\n${JSON_TEXT}\n完成。`).error, undefined);
    assert.strictEqual(parseImport(`\`\`\`json\n${JSON_TEXT}\n\`\`\``).error, undefined);
});

test('Windows 換行 (CRLF) 也能處理', () => {
    assert.strictEqual(parseImport(YAML_TEXT.replace(/\n/g, '\r\n')).error, undefined);
});

test('欄位路徑對應行號 (含清單項目)', () => {
    assert.strictEqual(lineOfPath(YAML_TEXT, 'version'), 1);
    assert.strictEqual(lineOfPath(YAML_TEXT, 'meta.title'), 3);
    assert.strictEqual(lineOfPath(YAML_TEXT, 'days[0].day_title'), 6);
    assert.strictEqual(lineOfPath(YAML_TEXT, 'days[0].timeline[0].title'), 9);
    assert.strictEqual(lineOfPath(YAML_TEXT, 'days[0].timeline[0].end_time'), 11);
    assert.strictEqual(lineOfPath(YAML_TEXT, 'days[0].timeline[1].duration'), 14);
    assert.strictEqual(lineOfPath(YAML_TEXT, 'days[0].timeline[1].start_time'), 12, '沒有這個欄位：用最接近的上層 (那個項目)');
    assert.strictEqual(lineOfPath(YAML_TEXT, 'nothing'), 0);
});

test('格式檢查不過：訊息代入行號 (貼上文字裡的行號) 與欄位', () => {
    const bad = YAML_TEXT.replace('start_time: "09:00"', 'start_time: "9點"');
    assert.strictEqual(parseImport(bad).error, '內容格式不正確：第 10 行，欄位 days[0].timeline[0].start_time。');
    const withPreface = `說明\n\n${bad}`;
    assert.strictEqual(parseImport(withPreface).error, '內容格式不正確：第 12 行，欄位 days[0].timeline[0].start_time。');
    const fenced = `說明\n\`\`\`yaml\n${bad}\n\`\`\``;
    assert.strictEqual(parseImport(fenced).error, '內容格式不正確：第 12 行，欄位 days[0].timeline[0].start_time。');
});

test('缺欄位：用最接近的上層那一行，欄位顯示完整路徑', () => {
    const noTitle = YAML_TEXT.replace('        title: "搭車"\n', '');
    assert.strictEqual(parseImport(noTitle).error, '內容格式不正確：第 12 行，欄位 days[0].timeline[1].title。');
    const noDays = 'version: 1\nmeta:\n  title: T';
    assert.strictEqual(parseImport(noDays).error, '內容格式不正確：第 1 行，欄位 days。');
});

test('同時有 start_time 和 duration、舊欄位 time：不過並指出欄位', () => {
    const both = YAML_TEXT.replace('        duration: 30', '        start_time: "12:00"\n        duration: 30');
    assert.ok(parseImport(both).error.includes('days[0].timeline[1].duration'));
    const old = 'meta:\n  title: T\ndays:\n  - day_number: 1\n    day_title: D\n    timeline: []';
    assert.ok(parseImport(old).error.startsWith('內容格式不正確：第 '));
});

test('版本比較新：不過，欄位是 version', () => {
    assert.strictEqual(parseImport('version: 2\nmeta:\n  title: T\ndays: []').error, '內容格式不正確：第 1 行，欄位 version。');
});

test('YAML 語法錯誤：用解析器的行號，欄位是最近的欄位名稱', () => {
    const broken = 'version: 1\nmeta:\n  title: "T\ndays: []';
    const r = parseImport(broken);
    assert.ok(/^內容格式不正確：第 \d+ 行，欄位 \S+。$/.test(r.error), r.error);
    const indent = `${YAML_TEXT}\n      bad: [`;
    assert.ok(parseImport(indent).error.startsWith('內容格式不正確：第 '));
});

test('不是行程的文字 (純說明、空白)：不過，不會丟出錯誤', () => {
    for (const text of ['', '   \n  ', '我想去東京玩三天', '- a\n- b']) {
        const r = parseImport(text);
        assert.ok(r.error && r.error.startsWith('內容格式不正確：第 '), `${text}: ${r.error}`);
    }
});

test('給 AI 的說明裡的範例：整段貼上 (含前面的說明) 也要能抽出並通過檢查', () => {
    const exampleStart = AI_PROMPT.indexOf('version: 1');
    const example = AI_PROMPT.slice(exampleStart, AI_PROMPT.indexOf('\n\n以下是我的行程文字'));
    const r = parseImport(`好的：\n${example}\n`);
    assert.strictEqual(r.error, undefined, r.error);
    assert.strictEqual(r.data.days[0].timeline.length, 3);
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}