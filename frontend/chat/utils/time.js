const ISO_WITH_TIMEZONE = /(Z|[+-]\d{2}:?\d{2})$/i;
const ISO_WITHOUT_TIMEZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

export function parseAppDate(value) {
    if (!value) {
        return null;
    }

    if (value instanceof Date) {
        return value;
    }

    if (typeof value !== 'string') {
        return new Date(value);
    }

    let normalized = value.trim();
    if (!normalized) {
        return null;
    }

    normalized = normalized.replace(/(\.\d{3})\d+/, '$1');

    if (ISO_WITHOUT_TIMEZONE.test(normalized) && !ISO_WITH_TIMEZONE.test(normalized)) {
        normalized = `${normalized}Z`;
    }

    return new Date(normalized);
}

export function getTimeValue(value) {
    const date = parseAppDate(value);
    return date && !Number.isNaN(date.getTime()) ? date.getTime() : 0;
}
