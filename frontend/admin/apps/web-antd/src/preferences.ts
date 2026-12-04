import { defineOverridesPreferences } from '@vben/preferences';
export const overrides = defineOverridesPreferences({
  app: {
    name: 'IM 管理台', locale: 'zh-CN', defaultHomePath: '/overview',
    defaultAvatar: `${import.meta.env.BASE_URL}logo.svg`, contentCompact: 'wide',
    enableCheckUpdates: false, enablePreferences: false, contentPadding: 0,
  },
  logo: { source: `${import.meta.env.BASE_URL}logo.svg` },
  theme: { mode: 'light', colorPrimary: '#15ac70' },
  sidebar: { width: 220 },
  breadcrumb: { showIcon: false },
  tabbar: { enable: true, keepAlive: false, persist: false, styleType: 'plain', showMaximize: false },
  widget: { notification: false, lockScreen: false, languageToggle: false, timezone: false, globalSearch: false },
  shortcutKeys: { globalLockScreen: false, globalPreferences: false, globalSearch: false },
  copyright: { enable: false },
  transition: { name: 'fade', loading: false },
});
