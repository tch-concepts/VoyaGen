// 畫面字句統一規則 (完成類「已＋動詞＋名詞」、短句不加句號)：核對原始碼裡的提示字句。
import assert from 'assert';
import fs from 'fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const editor = read('src/views/trip/editor.js');
const library = read('src/views/library.js');
const trip = read('src/views/trip/trip.js');
const importJs = read('src/views/import.js');
const itemForm = read('src/views/trip/item-form.js');
const infoForm = read('src/views/trip/info-form.js');
const dayForm = read('src/views/trip/day-form.js');
const create = read('src/views/create.js');
const privacy = read('privacy.html');

console.log('🔍 測試畫面字句...\n');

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
const has = (src, s) => assert.ok(src.includes(s), `應有：${s}`);
const lacks = (src, s) => assert.ok(!src.includes(s), `不應有：${s}`);

test('提示精簡版', () => {
    has(library, "'已下載行程檔'"); has(trip, "'已下載行程檔'");
    has(editor, "'已開啟編輯模式'"); has(editor, "'已關閉編輯模式'"); has(editor, "showToast('已刪除項目', 'success')"); has(editor, "showToast('已調整順序', 'success')");
    has(itemForm, "'已更新項目'");
    has(editor, '`已移至 Day ${toDayNumber}`'); has(editor, '`已移至 Day ${targetDayNumber}`');
    has(editor, '`已新增 Day ${newDayNum}`'); has(editor, "showToast('已刪除該日', 'success')"); has(editor, "showToast('行程至少須保留 1 天', 'info')");
    has(importJs, '`已上傳 ${successCount}/${total} 個行程`');
    for (const old of ['下載成功', '景點已刪除', '已調整景點卡片順序', '景點內容已更新', '已將景點移至', '最少需保留', '已刪除天數', '成功完成', '已開啟手動編輯模式']) {
        for (const src of [editor, library, trip, importJs, itemForm]) lacks(src, old);
    }
});

test('垃圾桶還原那句保留不動', () => {
    has(library, '`${summary}可從 Google Drive 垃圾桶還原。');
});

test('已確認的字句：不加句號的短句', () => {
    has(infoForm, "showToast('請輸入標題', 'error')"); has(dayForm, "showToast('請輸入標題', 'error')");
    has(read('src/data/new-trip.js'), "'天數須介於 1 至 60 天'"); has(create, 'showToast(DAYS_RANGE_MSG'); has(importJs, "showToast('已複製', 'success'");
    has(editor, "showToast('已復原上一次修改', 'success')"); has(editor, "showToast('已重做上一次修改', 'success')");
    has(dayForm, "showToast('已更新標題', 'success')"); has(infoForm, "showToast('已更新行程資訊', 'success')");
    for (const old of ['請輸入標題。', '天數須介於 1 至 30 天。', '天數須介於 1 至 30 天', "'已複製。'", '標題已更新。', '行程資訊已更新。', '已復原上一次修改。', '已重做上一次修改。']) {
        for (const src of [create, importJs, infoForm, dayForm, editor]) lacks(src, old);
    }
});

test('保留句號的字句', () => {
    has(importJs, "showToast('無法複製，請再試一次。'");
    has(read('src/data/import-text.js'), '內容格式不正確：第 ${line} 行，欄位 ${field}。');
    has(read('src/ui/account-menu.js'), '還有修改尚未儲存，確定要登出嗎？');
    has(read('src/data/validate.js'), '此行程檔的版本較新，請更新後再開啟。');
});

test('空的行程庫只留說明句，沒有標題', () => {
    lacks(library, '雲端資料夾空空如也');
    has(library, '您在 Google Drive 的 VoyaGen_Itineraries 資料夾中尚無行程。');
});

test('隱私權政策第 4 節：外部資源那句', () => {
    has(privacy, '此外，網頁會自 Google 載入資源，包括登入元件、字型與大頭貼圖片。開啟其他網址的行程檔案時');
    lacks(privacy, '自外部網址載入資源'); lacks(privacy, 'Tailwind CSS 的 CDN'); lacks(privacy, 'cdnjs');
});

test('隱私權政策：偏好設定儲存在瀏覽器的說明 (擁有者確認的字句)', () => {
    has(privacy, '您的偏好設定，例如上次檢視的天數與是否顯示交通，亦儲存於您的瀏覽器中。');
});

test('項目視窗字句：照擁有者核准的用語，不留舊字句', () => {
    const html = read('index.html');
    for (const s of ['編輯項目', '>名稱</label>', 'placeholder="輸入名稱"', '>類型</label>', '>活動</button>', '>交通</button>', '>地圖連結</label>', 'placeholder="貼上 Google 地圖連結"', '>說明</label>', 'placeholder="輸入說明"', '新增條列', '>備註</label>', '新增備註', 'data-tooltip="顯示交通"']) has(html, s);
    for (const old of ['編輯行程景點項目', '(Title)', '(Type)', '(Activity)', '(Transfer)', '(Map Link)', '(Description)', '(Notes)', '新增提醒', '新增卡片', '顯示交通與車程時間']) lacks(html, old);
    has(itemForm, 'placeholder="例如：建議提前預訂門票"'); has(itemForm, 'placeholder="標題"'); has(itemForm, 'placeholder="內容"');
    has(editor, "'此項目'}」嗎？"); has(editor, '及其中所有項目嗎？');
    lacks(editor, '景點簡介'); lacks(editor, '所有景點');
});
test('通知：交通開關、批次下載字句，進行中通知用「…」', () => {
    const timeline = read('src/views/trip/timeline.js');
    has(timeline, "on ? '已顯示交通' : '已隱藏交通'");
    has(library, '成功 ${successCount} 個，失敗 ${total - successCount} 個。');
    lacks(library, '批次下載：成功 ${successCount} 個，沒成功');
    for (const src of [library, importJs]) lacks(src, '...`, \'info\', 0');
    lacks(library, "'正在下載行程 YAML 檔案...'");
});

test('所有 showToast 字串不含 emoji', () => {
    const files = ['src/views/library.js', 'src/views/import.js', 'src/views/create.js', 'src/views/trip/editor.js', 'src/views/trip/item-form.js',
        'src/views/trip/trip.js', 'src/views/trip/info-form.js', 'src/views/trip/day-form.js', 'src/views/trip/timeline.js', 'src/views/trip/print.js', 'src/views/trip/save-status.js'];
    const emoji = /\p{Extended_Pictographic}/u;
    for (const f of files) {
        const src = read(f);
        for (const m of src.matchAll(/showToast\(([^\n]*)/g)) assert.ok(!emoji.test(m[1]), `${f} 的 showToast 含 emoji：${m[1]}`);
    }
});
if (failed > 0) {
    console.error(`\n❌ ${failed} 個測試案例未通過。`);
    process.exit(1);
} else {
    console.log(`\n🎉 通過所有 ${passed} 個單元測試！`);
    process.exit(0);
}