const candidates = /(?:https?:\/\/|www\.)[^\s<>"'`，。！？；：、（）【】]+/giu;

export function splitMessageLinks(value) {
    const text = String(value || ''), parts = [];
    let cursor = 0;
    for (const match of text.matchAll(candidates)) {
        let label = match[0].replace(/[.,;:!?]+$/, '');
        for (const [close, open] of [[')', '('], [']', '['], ['}', '{']]) {
            while (label.endsWith(close) && label.split(close).length > label.split(open).length) label = label.slice(0, -1);
        }
        let url;
        try { url = new URL(/^www\./i.test(label) ? 'https://' + label : label); } catch { continue; }
        if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) continue;
        if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index) });
        parts.push({ text: label, href: url.href }); cursor = match.index + label.length;
    }
    if (cursor < text.length) parts.push({ text: text.slice(cursor) });
    return parts.length ? parts : [{ text }];
}
