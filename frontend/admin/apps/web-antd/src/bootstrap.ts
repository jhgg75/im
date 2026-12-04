import { createApp, watchEffect } from 'vue';
import Antd from 'ant-design-vue';
import { setupI18n } from '@vben/locales';
import { initStores, useAccessStore } from '@vben/stores';
import '@vben/styles';
import '@vben/styles/antd';
import App from './app.vue';
import { menus, router } from './router';
import './styles.css';
export async function bootstrap(namespace: string) {
  const app = createApp(App);
  await setupI18n(app, { defaultLocale: 'zh-CN' });
  await initStores(app, { namespace });
  useAccessStore().setAccessMenus(menus);
  app.use(Antd); app.use(router);
  watchEffect(() => { document.title = `${String(router.currentRoute.value.meta.title || '登录')} · IM 管理台`; });
  await router.isReady(); app.mount('#app');
}
