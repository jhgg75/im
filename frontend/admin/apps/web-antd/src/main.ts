import { initPreferences } from '@vben/preferences';
import { unmountGlobalLoading } from '@vben/utils';
import { overrides } from './preferences';
async function main() {
  const namespace = `${import.meta.env.VITE_APP_NAMESPACE}-${import.meta.env.VITE_APP_VERSION}-${import.meta.env.PROD ? 'prod' : 'dev'}`;
  await initPreferences({ namespace, overrides });
  const { bootstrap } = await import('./bootstrap');
  await bootstrap(namespace);
  unmountGlobalLoading();
}
main().catch(() => {
  document.getElementById('app')!.textContent = '管理台加载失败，请刷新页面重试。';
  unmountGlobalLoading();
});
