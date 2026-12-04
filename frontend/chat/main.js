import App from './App.vue';
import { createSSRApp } from 'vue';
import { appearanceMode } from './utils/theme.js';
import LoadingSkeleton from './components/LoadingSkeleton.vue';
import { installUiTranslations } from './utils/i18n.js';

export function createApp() {
    const app = createSSRApp(App);
    installUiTranslations(app);
    app.component('LoadingSkeleton', LoadingSkeleton);
    app.mixin({
        computed: {
            appThemeClass() {
                return `im-theme-${appearanceMode.value}`;
            }
        }
    });
    return {
        app
    };
}
