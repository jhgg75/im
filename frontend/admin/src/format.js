const numberFormatter = new Intl.NumberFormat('zh-CN');
const dateFormatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const timeFormatter = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const utcWithoutOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

export const formatNumber = (value) => value == null ? '—' : numberFormatter.format(value);
export const formatTime = (value) => timeFormatter.format(value);
export function parseDate(value) {
    const timestamp = typeof value === 'string' && utcWithoutOffset.test(value) ? value + 'Z' : value;
    return new Date(timestamp);
}

export function formatDate(value) {
    const parsed = parseDate(value);
    return value && Number.isFinite(parsed.getTime()) ? dateFormatter.format(parsed) : '—';
}

export const initial = (value) => Array.from(value || '')[0]?.toUpperCase() || '·';
