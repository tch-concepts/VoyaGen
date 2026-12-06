/**
 * VoyaGen YAML / JSON 雙向轉換與解析工具模組
 * 依賴 js-yaml (CDN 全域變數 jsyaml)
 */

/**
 * 智慧解析 YAML 或 JSON 字串 (js-yaml 可相容解析 JSON)
 * @param {string} text 
 * @returns {Object}
 */
function parseYamlOrJson(text) {
    if (!text || typeof text !== 'string') {
        throw new Error('未提供有效的文字內容');
    }

    // 1. 清除 Markdown 程式碼區塊標記 ```yaml, ```json, ```
    let cleanText = text.replace(/```(yaml|json)?/gi, '').replace(/```/g, '').trim();

    // 2. 優先使用 jsyaml 解析
    if (typeof jsyaml !== 'undefined' && typeof jsyaml.load === 'function') {
        try {
            const result = jsyaml.load(cleanText);
            if (result && typeof result === 'object') {
                // 沒加引號的日期 (例如 2026-12-06) 會被 js-yaml 讀成 Date，轉回文字，和加引號的結果一樣
                return datesToText(result);
            }
        } catch (e) {
            console.warn('jsyaml 解析失敗，嘗試 JSON 容錯解析:', e.message);
        }
    }

    // 3. Fallback 到原生 JSON 解析
    try {
        return JSON.parse(cleanText);
    } catch (e) {
        throw new Error(`YAML/JSON 解析失敗: ${e.message}`);
    }
}

/**
 * 把物件裡所有 Date 換成文字：只有日期的 (UTC 午夜) 變成 YYYY-MM-DD，有時間的變成 ISO 8601。
 * js-yaml 4.1.0 的預設 schema 會把 YAML timestamp 讀成 UTC 的 Date，所以用 UTC 取年月日。
 */
function datesToText(value) {
    if (value instanceof Date) {
        if (isNaN(value.getTime())) return '';
        const iso = value.toISOString();
        return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
    }
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) value[i] = datesToText(value[i]);
        return value;
    }
    if (value && typeof value === 'object') {
        for (const key of Object.keys(value)) value[key] = datesToText(value[key]);
        return value;
    }
    return value;
}

/**
 * 將 JavaScript 物件導出為格式化良好的 YAML 字串
 * @param {Object} obj 
 * @returns {string}
 */
function dumpYaml(obj) {
    if (!obj || typeof obj !== 'object') {
        return '';
    }

    if (typeof jsyaml !== 'undefined' && typeof jsyaml.dump === 'function') {
        try {
            return jsyaml.dump(obj, {
                indent: 2,
                lineWidth: -1,
                noRefs: true,
                skipInvalid: true,
                quotingType: '"',
                forceQuotes: false
            });
        } catch (e) {
            console.error('jsyaml 轉檔失敗，改用 JSON:', e);
        }
    }

    return JSON.stringify(obj, null, 2);
}

// 暴露全域 API
const voyaYamlApi = { parseYamlOrJson, dumpYaml };
if (typeof window !== 'undefined') {
    window.voyaYaml = voyaYamlApi;
}
if (typeof globalThis !== 'undefined') {
    globalThis.voyaYaml = voyaYamlApi; // 給 Node 測試用
}
