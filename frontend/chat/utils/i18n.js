import { ref } from 'vue';
import { initVueI18n } from '@dcloudio/uni-i18n';
import simplified from '@/locales/zh-Hans.json';
import traditional from '@/locales/zh-Hant.json';
import english from '@/locales/en.json';

const storageKey = 'im-language';
let launched = false;
export const languageChoices = [
    { value: 'zh-Hans', label: '简体中文' },
    { value: 'zh-Hant', label: '繁體中文' },
    { value: 'en', label: 'English' }
];
export const currentLanguage = ref('zh-Hans');
const runtime = initVueI18n('zh-Hans', { 'zh-Hans': simplified, 'zh-Hant': traditional, en: english }, 'zh-Hans');
const patterns = Object.keys(simplified).filter(key => /\{\w+\}/.test(key)).map(key => {
    const names = [];
    const pattern = key.split(/(\{\w+\})/).map(part => {
        if (/^\{\w+\}$/.test(part)) { names.push(part.slice(1, -1)); return '(.+?)'; }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    return { key, names, expression: new RegExp('^' + pattern + '$') };
});

export function translateUi(text, values) {
    currentLanguage.value;
    if (typeof text !== 'string') return text;
    if (Object.prototype.hasOwnProperty.call(simplified, text)) return runtime.t(text, values);
    if (currentLanguage.value !== 'zh-Hans' && /[\u3400-\u9fff]/.test(text)) {
        for (const pattern of patterns) {
            const match = pattern.expression.exec(text);
            if (match) return runtime.t(pattern.key, Object.fromEntries(pattern.names.map((name, index) => [name, match[index + 1]])));
        }
    }
    return text;
}

export function setLanguage(locale) {
    if (!languageChoices.some(choice => choice.value === locale)) throw Error('不支持此语言');
    uni.setStorageSync(storageKey, locale);
    runtime.setLocale(locale);
    currentLanguage.value = locale;
    uni.setLocale?.(locale);
    if (launched) syncLanguageNavigation();
    // #ifdef H5
    document.documentElement.lang = locale === 'en' ? 'en' : locale;
    document.title = translateUi('IM 即时通讯');
    // #endif
}

export function syncLanguageNavigation() {
    launched = true;
    ['聊天', '通讯录', '发现', '我'].forEach((text, index) => {
        uni.setTabBarItem?.({ index, text: translateUi(text), fail: () => {} });
    });
}

export function initializeLanguage() {
    const saved = uni.getStorageSync(storageKey);
    setLanguage(languageChoices.some(choice => choice.value === saved) ? saved : 'zh-Hans');
}

export function installUiTranslations(application) {
    application.config.globalProperties.$ui = translateUi;
}

export function formatUiDate(value, options) {
    return new Intl.DateTimeFormat(currentLanguage.value === 'en' ? 'en-US' : currentLanguage.value === 'zh-Hant' ? 'zh-TW' : 'zh-CN', options).format(new Date(value));
}
