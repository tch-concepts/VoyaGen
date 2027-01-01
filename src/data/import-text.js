/**
 * 匯入：從貼上的文字找出 YAML (或 JSON) 行程，解析並用第 8 步的格式檢查。純資料，不碰畫面與網路。
 * 不過時回傳「內容格式不正確：第 N 行，欄位 X。」(行號是貼上的文字裡的行號，從 1 起算)。
 */
import jsyaml from 'js-yaml';
import { findDataProblem } from './validate.js';

// 貼上的文字裡，YAML 開頭的判斷：最上層的 version、meta、days，或 JSON 的 {
const YAML_START = /^(version|meta|days)\s*:/;
const YAML_KEY = /^[A-Za-z_][\w-]*\s*:/;
const FENCE = /^\s*```[\w-]*\s*$/;

/**
 * 從貼上的文字找出 YAML 段落：去掉前後的說明文字與 ``` 標記。
 * 回傳 { text, startLine }，startLine 是這段在原文裡的第一行 (從 1 起算)。
 */
export function extractYaml(input) {
    const lines = String(input === null || input === undefined ? '' : input).replace(/\r\n?/g, '\n').split('\n');

    // 1. 有 ``` 標記：取標記裡面的內容 (多段時取第一段看起來像行程的)
    const blocks = [];
    for (let i = 0; i < lines.length; i++) {
        if (!FENCE.test(lines[i])) continue;
        let j = i + 1;
        while (j < lines.length && !FENCE.test(lines[j])) j++;
        blocks.push({ start: i + 1, end: j }); // 內容是 lines[start .. end)；沒有結尾標記時到最後一行
        i = j;
    }
    if (blocks.length > 0) {
        const looksLikeTrip = (b) => lines.slice(b.start, b.end).some(l => YAML_START.test(l) || /^\s*\{/.test(l));
        const block = blocks.find(looksLikeTrip) || blocks[0];
        return { text: trimBlankEnds(lines.slice(block.start, block.end)).join('\n'), startLine: block.start + 1 + leadingBlank(lines.slice(block.start, block.end)) };
    }

    // 2. 沒有標記：從第一個最上層的 version／meta／days (或 JSON 的 {) 開始
    let start = lines.findIndex(l => YAML_START.test(l) || /^\s*\{\s*$/.test(l));
    if (start < 0) {
        start = lines.findIndex(l => l.trim() !== '');
        if (start < 0) return { text: '', startLine: 1 };
        return { text: trimBlankEnds(lines.slice(start)).join('\n'), startLine: start + 1 };
    }
    let end = lines.length;
    if (/^\s*\{/.test(lines[start])) {
        // JSON：到最後一個以 } 結尾的行
        for (let k = lines.length - 1; k > start; k--) {
            if (lines[k].trimEnd().endsWith('}')) { end = k + 1; break; }
        }
    } else {
        // YAML：遇到第一行不像 YAML 的說明文字就結束 (空行、縮排行、註解、清單項目、最上層的「名稱:」都算 YAML)
        for (let k = start + 1; k < lines.length; k++) {
            const l = lines[k];
            const yamlish = l.trim() === '' || /^\s/.test(l) || l.startsWith('#') || /^-(\s|$)/.test(l) || YAML_KEY.test(l);
            if (!yamlish) { end = k; break; }
        }
    }
    return { text: trimBlankEnds(lines.slice(start, end)).join('\n'), startLine: start + 1 };
}

function leadingBlank(lines) {
    let n = 0;
    while (n < lines.length && lines[n].trim() === '') n++;
    return n;
}

function trimBlankEnds(lines) {
    let a = 0;
    let b = lines.length;
    while (a < b && lines[a].trim() === '') a++;
    while (b > a && lines[b - 1].trim() === '') b--;
    return lines.slice(a, b);
}

// 每一行的縮排、是不是清單項目、行上的欄位名稱 (清單項目同一行的「- 欄位:」算在項目內)
function describeLines(text) {
    return text.split('\n').map((raw) => {
        const indent = raw.length - raw.trimStart().length;
        const item = /^\s*-(\s|$)/.test(raw);
        const rest = raw.replace(/^\s*-\s+/, (m) => m);
        const keyStart = item ? indent + (raw.slice(indent).match(/^-\s+/) || ['-'])[0].length : indent;
        const km = /^["']?([A-Za-z_][\w.-]*)["']?\s*:(\s|$)/.exec(raw.slice(keyStart));
        return { indent, item, key: km ? km[1] : null, keyIndent: keyStart, blank: raw.trim() === '' || raw.trim().startsWith('#'), raw, rest };
    });
}

/**
 * 欄位路徑 (例如 days[0].timeline[1].start_time) 在 YAML 文字裡的行號 (從 1 起算)。
 * 找不到完整路徑時回傳最接近的上層那一行；完全找不到回傳 0。
 */
export function lineOfPath(text, path) {
    const tokens = [...String(path).matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map(m => (m[2] !== undefined ? { index: Number(m[2]) } : { key: m[1] }));
    const info = describeLines(text);
    let from = 0;
    let to = info.length;
    let best = -1;
    for (const token of tokens) {
        if (token.key !== undefined) {
            let found = -1;
            for (let i = from; i < to; i++) {
                if (info[i].key !== token.key) continue;
                if (found < 0 || info[i].keyIndent < info[found].keyIndent) found = i;
            }
            if (found < 0) break;
            best = found;
            const level = info[found].keyIndent;
            let end = to;
            for (let j = found + 1; j < to; j++) {
                if (info[j].blank) continue;
                if (info[j].indent < level || (info[j].indent === level && !info[j].item)) { end = j; break; }
            }
            from = found + 1;
            to = end;
        } else {
            const items = [];
            let base = -1;
            for (let i = from; i < to; i++) {
                if (!info[i].item) continue;
                if (base < 0) base = info[i].indent;
                if (info[i].indent === base) items.push(i);
            }
            const found = items[token.index];
            if (found === undefined) break;
            best = found;
            const next = items[token.index + 1];
            from = found;
            to = next === undefined ? to : next;
        }
    }
    return best + 1;
}

// 語法錯誤所在行附近的欄位名稱：該行往上找最近的「欄位:」；都沒有就用該行的文字 (最多 20 字)
function nearestKey(text, lineIndex) {
    const info = describeLines(text);
    for (let i = Math.min(lineIndex, info.length - 1); i >= 0; i--) {
        if (info[i].key) return info[i].key;
    }
    const line = (info[lineIndex] ? info[lineIndex].raw : '').trim();
    return line.slice(0, 20) || 'version';
}

export function formatProblem(line, field) {
    return `內容格式不正確：第 ${line} 行，欄位 ${field}。`;
}

/**
 * 貼上的文字 -> 行程資料。
 * 成功回傳 { data }；失敗回傳 { error }，error 是要顯示的訊息。
 * 找行號的方式：YAML 語法錯誤用解析器回報的行號 (欄位用該行附近最近的欄位名稱)；
 * 格式檢查不過時，用欄位路徑找出它在文字裡的行；找不到完整路徑就用最接近的上層那一行 (再找不到是第一行)，欄位仍顯示完整路徑。
 */
export function parseImport(input) {
    const { text, startLine } = extractYaml(input);
    let data;
    try {
        data = jsyaml.load(text, { schema: jsyaml.JSON_SCHEMA });
    } catch (e) {
        const rel = e && e.mark && Number.isInteger(e.mark.line) ? e.mark.line : 0;
        return { error: formatProblem(startLine + rel, nearestKey(text, rel)) };
    }
    const problem = findDataProblem(data);
    if (problem) {
        const field = problem.path || 'version';
        const rel = problem.path ? lineOfPath(text, problem.path) : 0;
        return { error: formatProblem(startLine + Math.max(rel, 1) - 1, field) };
    }
    return { data };
}
