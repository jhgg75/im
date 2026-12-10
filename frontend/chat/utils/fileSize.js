import { translateUi } from './i18n.js';

export function formatFileSize(value) {
    const size = Number(value);
    if (!Number.isFinite(size) || size < 0) return translateUi('文件');
    if (size < 1024) return `${size} B`;
    if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`;
    return size < 1024 ** 3 ? `${(size / 1024 ** 2).toFixed(1)} MB` : `${(size / 1024 ** 3).toFixed(1)} GB`;
}
