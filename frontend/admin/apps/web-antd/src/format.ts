export function parseDate(value: string) {
  return new Date(/[zZ]$|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}
export function formatDate(value?: null | string) {
  if (!value) return '—';
  const date = parseDate(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}
export const errorMessage = (value: unknown) => value instanceof Error ? value.message : '操作未完成，请重试';
export const initial = (value?: null | string) => Array.from(value || '?')[0]?.toUpperCase();
