// 「複製給 AI 的說明」全文要和 roadmap\prompt-v1-draft.md 裡 ~~~~text 與 ~~~~ 之間的內容一字不差。
// roadmap 資料夾只在本機 (不在版本控制裡)；沒有草稿檔時 (例如 CI) 只檢查全文的基本內容。
import assert from 'assert';
import fs from 'fs';

const { AI_PROMPT } = await import('../src/data/ai-prompt.js');

console.log('🔍 測試給 AI 的說明...\n');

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

const draftUrl = new URL('../roadmap/prompt-v1-draft.md', import.meta.url);

test('和草稿檔一致 (本機有草稿檔時)', () => {
    if (!fs.existsSync(draftUrl)) { console.log('   (沒有 roadmap 草稿檔，略過一致性核對)'); return; }
    const draft = fs.readFileSync(draftUrl, 'utf8').replace(/\r\n/g, '\n');
    const start = draft.indexOf('~~~~text\n') + '~~~~text\n'.length;
    const end = draft.lastIndexOf('\n~~~~');
    assert.ok(start > 8 && end > start);
    assert.strictEqual(AI_PROMPT, draft.slice(start, end));
});

test('全文的基本內容：開頭、範例、結尾', () => {
    assert.ok(AI_PROMPT.startsWith('你是旅遊行程整理助手。'));
    assert.ok(AI_PROMPT.includes('【規則】') && AI_PROMPT.includes('【欄位說明】') && AI_PROMPT.includes('【範例】'));
    assert.ok(AI_PROMPT.includes('version: 1\nmeta:\n  title: "2026 日本京都大阪 5天4夜"'));
    assert.ok(AI_PROMPT.endsWith('以下是我的行程文字：'));
    assert.ok(!AI_PROMPT.includes('~~~~'));
});

if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}