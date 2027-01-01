/**
 * 畫面事件的委派分派：HTML 裡不寫事件，元素只標 data-action="名稱" 加 data-* 參數。
 * 每個畫面模組用 bindActions(根元素, { 事件種類: { 名稱: 處理函式 } }) 註冊自己的分派表，
 * 事件發生時由 event.target.closest('[data-action]') 找到元素，再呼叫表裡的函式 (el, event)。
 * scripts\check-inline-handlers.js 會核對 HTML 與 src 用到的名稱和分派表是否一致。
 */
import { toPositiveInt } from '../data/validate.js';

// 在 root 上為每種事件各註冊一個委派監聽器 (沒有 document 的環境，例如單元測試，略過)
// 同一個根元素、同一種事件只裝一個監聽器，各畫面的分派表依註冊順序放在同一份清單裡，
// 這樣內層元素的處理函式呼叫 event.stopPropagation() 時，外層元素 (可能屬於另一個畫面) 也不會被觸發，和原本的冒泡一樣。
const listenersByRoot = new WeakMap(); // root -> Map(事件種類 -> 分派表清單)
export function bindActions(root, tables) {
    if (!root || typeof root.addEventListener !== 'function') return;
    let byType = listenersByRoot.get(root);
    if (!byType) { byType = new Map(); listenersByRoot.set(root, byType); }
    for (const [type, table] of Object.entries(tables)) {
        let list = byType.get(type);
        if (!list) {
            list = [];
            byType.set(type, list);
            root.addEventListener(type, (event) => dispatchAction(event, list));
        }
        list.push(table);
    }
}

// 從事件目標往外找 data-action，表裡有的名稱就呼叫。
// 重現原本行內事件的冒泡：處理函式呼叫 event.stopPropagation() 就不再往外找；
// event.currentTarget 暫時指向符合的元素 (原本行內事件的 this / currentTarget)。
export function dispatchAction(event, tables) {
    let target = event.target;
    if (target && target.nodeType === 3) target = target.parentElement; // 文字節點
    if (!target || typeof target.closest !== 'function') return;
    let stopped = false;
    const realStop = event.stopPropagation;
    event.stopPropagation = function (...args) {
        stopped = true;
        if (typeof realStop === 'function') return realStop.apply(this, args);
    };
    try {
        for (let el = target.closest('[data-action]'); el && !stopped; el = el.parentElement ? el.parentElement.closest('[data-action]') : null) {
            const name = el.getAttribute('data-action');
            const table = tables.find(t => Object.prototype.hasOwnProperty.call(t, name));
            if (!table) continue;
            Object.defineProperty(event, 'currentTarget', { value: el, configurable: true });
            table[name](el, event);
        }
    } finally {
        delete event.stopPropagation;
        delete event.currentTarget;
    }
}

// data-* 參數：從元素讀出並驗證；不合格回傳 null (呼叫端什麼都不做)
// 純數字字串轉成正整數 (例如 <select> 的 value)
export function parsePositiveInt(raw) {
    return (typeof raw === 'string' && /^\d{1,15}$/.test(raw)) ? toPositiveInt(Number(raw)) : null;
}

// 正整數 (例如 data-day)
export function positiveIntParam(el, name) {
    return parsePositiveInt(el.getAttribute('data-' + name));
}

// 0 以上的整數 (例如 data-index)
export function indexParam(el, name) {
    const raw = el.getAttribute('data-' + name);
    return (typeof raw === 'string' && /^\d{1,15}$/.test(raw)) ? Number(raw) : null;
}

// 時間軸項目的 data-day 與 data-index：兩個都合格才回傳 { day, index }，否則 null
export function itemParams(el) {
    const day = positiveIntParam(el, 'day');
    const index = indexParam(el, 'index');
    return (day === null || index === null) ? null : { day, index };
}

// 移動方向：只收 -1 或 1
export function directionParam(el, name) {
    const raw = el.getAttribute('data-' + name);
    return raw === '-1' ? -1 : (raw === '1' ? 1 : null);
}
