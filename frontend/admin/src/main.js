import { createApp, watch } from 'vue';
import {
    ElAlert, ElButton, ElConfigProvider, ElDialog, ElDrawer, ElDropdown,
    ElDropdownItem, ElDropdownMenu, ElIcon, ElInput, ElMenu, ElMenuItem, ElPagination
} from 'element-plus';
import 'element-plus/es/components/alert/style/css';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/drawer/style/css';
import 'element-plus/es/components/dropdown/style/css';
import 'element-plus/es/components/icon/style/css';
import 'element-plus/es/components/input/style/css';
import 'element-plus/es/components/loading/style/css';
import 'element-plus/es/components/menu/style/css';
import 'element-plus/es/components/message/style/css';
import 'element-plus/es/components/pagination/style/css';
import 'element-plus/es/components/table/style/css';
import '@pureadmin/table/dist/style.css';
import './styles.css';
import App from './App.vue';
import router from './router.js';
import { session } from './session.js';

watch(session, (account) => {
    if (!account && router.currentRoute.value.name !== 'login') {
        router.replace({ name: 'login' });
    }
});

const app = createApp(App);
for (const component of [
    ElAlert, ElButton, ElConfigProvider, ElDialog, ElDrawer, ElDropdown,
    ElDropdownItem, ElDropdownMenu, ElIcon, ElInput, ElMenu, ElMenuItem, ElPagination
]) {
    app.use(component);
}
app.use(router).mount('#app');
