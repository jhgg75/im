import { createRouter, createWebHashHistory } from 'vue-router';
import { session } from './session.js';

const router = createRouter({
    history: createWebHashHistory(),
    routes: [
        { path: '/login', name: 'login', component: () => import('./views/LoginView.vue'), meta: { title: '管理员登录' } },
        {
            path: '/',
            component: () => import('./layout/AdminLayout.vue'),
            meta: { requiresAdmin: true },
            children: [
                { path: 'feedback', name: 'feedback', component: () => import('./views/FeedbackView.vue'), meta: { title: '意见反馈' } },
                { path: '', name: 'overview', component: () => import('./views/OverviewView.vue'), meta: { title: '概览' } },
                { path: 'users', name: 'users', component: () => import('./views/DirectoryView.vue'), props: { kind: 'users' }, meta: { title: '用户管理' } },
                { path: 'groups', name: 'groups', component: () => import('./views/DirectoryView.vue'), props: { kind: 'groups' }, meta: { title: '群聊管理' } },
                { path: 'desktop-releases', name: 'desktop-releases', component: () => import('./views/DesktopReleasesView.vue'), meta: { title: '客户端版本' } }
            ]
        },
        { path: '/:pathMatch(.*)*', redirect: { name: 'overview' } }
    ]
});

router.beforeEach((to) => {
    if (to.meta.requiresAdmin && !session.value) return { name: 'login' };
    if (to.name === 'login' && session.value) return { name: 'overview' };
});

router.afterEach((to) => {
    document.title = to.meta.title + ' - IM 管理台';
});

export default router;
