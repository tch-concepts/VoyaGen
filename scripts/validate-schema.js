import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Ajv from 'ajv';
import { validateItineraryData } from '../src/data/validate.js';
import { voyaYaml } from '../src/data/yaml.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const schemaPath = path.join(rootDir, 'schema.json');
const templatesDirs = [path.join(rootDir, 'public', 'templates'), path.join(rootDir, 'templates')].filter(d => fs.existsSync(d));

// 讀取 Schema
if (!fs.existsSync(schemaPath)) {
    console.error('❌ 找不到 schema.json');
    process.exit(1);
}

const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));
const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);

// 搜尋 templates 目錄下的所有 JSON 與 YAML 檔案
function findJsonFiles(dir) {
    let results = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);
        if (stat && stat.isDirectory()) {
            results = results.concat(findJsonFiles(fullPath));
        } else if (file.endsWith('.json') || file.endsWith('.yaml') || file.endsWith('.yml')) {
            results.push(fullPath);
        }
    });
    return results;
}

// YAML 只驗受版控的 public/templates (根目錄 templates/ 是本機私人檔，不在驗證範圍)
const publicDir = path.join(rootDir, 'public', 'templates');
const jsonFiles = templatesDirs.flatMap(findJsonFiles).filter(f => f.endsWith('.json') || f.startsWith(publicDir));

console.log(`🔍 找到 ${jsonFiles.length} 個行程範本檔進行格式驗證...\n`);

let hasError = false;

jsonFiles.forEach(filePath => {
    const relativePath = path.relative(rootDir, filePath);
    try {
        const fileContent = fs.readFileSync(filePath, 'utf-8');
        const jsonData = filePath.endsWith('.json') ? JSON.parse(fileContent) : voyaYaml.parseYamlOrJson(fileContent);
        // 欄位與型別看 schema.json；時間三選一、日期、theme 名稱等跨欄位規則看 validate.js
        const valid = validate(jsonData);
        const crossFieldError = valid ? validateItineraryData(jsonData) : '';

        if (valid && !crossFieldError) {
            console.log(`✅ [PASS] ${relativePath}`);
        } else {
            hasError = true;
            console.error(`❌ [FAIL] ${relativePath}`);
            if (crossFieldError) console.error("   - ${crossFieldError}");
            (validate.errors || []).forEach(err => {
                console.error(`   - 欄位: ${err.instancePath || '(root)'}`);
                console.error(`     錯誤: ${err.message}`);
                if (err.params) console.error(`     細節: ${JSON.stringify(err.params)}`);
            });
            console.error('');
        }
    } catch (e) {
        hasError = true;
        console.error(`💥 [ERROR] ${relativePath}: 語法解析失敗 (${e.message})\n`);
    }
});

if (hasError) {
    console.error('❌ 驗證完成：存在未通過格式規範的行程資料。');
    process.exit(1);
} else {
    console.log('\n🎉 所有行程範本均完全符合 schema.json 規範！');
    process.exit(0);
}
