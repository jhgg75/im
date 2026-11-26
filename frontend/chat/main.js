import App from './App.vue';
import { createSSRApp } from 'vue';
import { appearanceMode } from './utils/theme.js';

export function createApp() {
    const app = createSSRApp(App);
    app.mixin({
        computed: {
            appThemeClass() {
                return appearanceMode.value === 'dark' ? 'im-theme-dark' : 'im-theme-light';
            }
        }
    });
    return {
        app
    };
}
