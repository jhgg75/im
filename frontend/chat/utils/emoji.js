import entries from './wechatEmoji.json';
import embedded from './wechatEmojiAssets.json';

export const emojiList = Object.freeze(entries.map(entry => entry.token));
const assets = new Map(entries.map(entry => [entry.token, typeof document !== 'undefined'
    ? embedded.images[entry.file] : `/static/emoji/wechat/${entry.file}`]));
const decoded = new Map();
let warming;

export function preloadEmojiAssets() {
    if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve(false);
    if (warming) return warming;
    let next = 0, complete = true;
    warming = Promise.all(Array.from({ length: 4 }, async () => {
        while (next < entries.length) {
            const entry = entries[next++];
            if (decoded.has(entry.file)) continue;
            const image = new Image(); image.decoding = 'async';
            const ready = await new Promise(resolve => {
                image.onload = () => resolve(true);
                image.onerror = () => resolve(false);
                image.src = embedded.images[entry.file];
            });
            if (ready) decoded.set(entry.file, image);
            else complete = false;
        }
    })).then(() => { if (!complete) warming = null; return complete; });
    return warming;
}
// Match only equivalent old Unicode faces. Never alter stored message content.
const legacyNames = {
    '🙂': '微笑', '😍': '色', '😎': '得意', '😭': '流泪', '🤐': '闭嘴', '😴': '睡',
    '😢': '大哭', '😡': '发怒', '😛': '调皮', '😁': '呲牙', '😲': '惊讶', '🙁': '难过',
    '🤮': '吐', '🤭': '偷笑', '😊': '愉快', '🙄': '白眼', '😨': '惊恐', '😄': '憨笑',
    '🤬': '咒骂', '🤫': '嘘', '😵': '晕', '💀': '骷髅', '👏': '鼓掌', '😚': '亲亲',
    '🥺': '可怜', '😷': '生病', '😳': '脸红', '😂': '破涕为笑', '😱': '恐惧', '😞': '失望',
    '😒': '无语', '😏': '奸笑', '😟': '皱眉', '😓': '汗', '🤩': '哇', '👄': '嘴唇',
    '❤': '爱心', '💔': '心碎', '👍': '强', '👎': '弱', '🤝': '握手', '✌': '胜利',
    '✊': '拳头', '👌': 'OK', '🙏': '合十', '🍺': '啤酒', '☕': '咖啡', '🎂': '蛋糕',
    '🌹': '玫瑰', '🥀': '凋谢', '🔪': '菜刀', '💣': '炸弹', '🎁': '礼物', '🎉': '庆祝',
    '🌙': '月亮', '☀': '太阳', '💩': '便便', '🐷': '猪头'
};
const fallback = new Set(['🥹', '🫠', '🫡', '🫣', '🫶']);
const atoms = /\[[^\]\r\n]{1,32}\]|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*/gu;

export function canonicalEmoji(text) {
    if (assets.has(text)) return text;
    const key = text.replace(/\uFE0F/g, '');
    return Object.prototype.hasOwnProperty.call(legacyNames, key) ? `[${legacyNames[key]}]` : '';
}

export function splitEmojiText(value) {
    const text = String(value || '');
    const parts = [];
    let end = 0;
    for (const match of text.matchAll(atoms)) {
        const raw = match[0];
        const canonical = canonicalEmoji(raw);
        const image = assets.get(canonical) || (fallback.has(raw.replace(/\uFE0F/g, '')) ? `/static/emoji/${raw.codePointAt(0).toString(16)}.png` : '');
        if (!image) continue;
        if (match.index > end) parts.push({ text: text.slice(end, match.index), image: '' });
        parts.push({ text: raw, image });
        end = match.index + raw.length;
    }
    if (end < text.length) parts.push({ text: text.slice(end), image: '' });
    return parts;
}
