import { watch } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { LayoutGrid, UserRoundPen, MessageSquareCode, Inbox, SquareCode, LockKeyhole, Bell, Settings } from '@vben/icons';
import type { MenuRecordRaw } from '@vben/types';
import { session } from './session';
export const menus: MenuRecordRaw[] = [
  { name: '系统概览', path: '/overview', icon: LayoutGrid },
  { name: '用户管理', path: '/users', icon: UserRoundPen },
  { name: '群聊管理', path: '/groups', icon: MessageSquareCode },
  { name: '系统公告', path: '/announcements', icon: Bell },
  { name: '意见反馈', path: '/feedback', icon: Inbox },
  { name: '客户端版本', path: '/desktop-releases', icon: SquareCode },
  { name: '后台任务', path: '/background-tasks', icon: Settings },
  { name: '账号安全', path: '/account', icon: LockKeyhole },
];
export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login', component: () => import('./auth-layout.vue'),
      children: [
        { path: '', name: 'Login', component: () => import('./views/LoginView.vue'), meta: { title: '登录' } },
      ],
    },
    { path: '/', component: () => import('./layout.vue'), redirect: '/overview', children: [
      { path: 'overview', name: 'Overview', component: () => import('./views/OverviewView.vue'), meta: { title: '系统概览' } },
      { path: 'users', name: 'Users', component: () => import('./views/DirectoryView.vue'), props: { kind: 'users' }, meta: { title: '用户管理' } },
      { path: 'groups', name: 'Groups', component: () => import('./views/DirectoryView.vue'), props: { kind: 'groups' }, meta: { title: '群聊管理' } },
      { path: 'announcements', name: 'Announcements', component: () => import('./views/AnnouncementsView.vue'), meta: { title: '系统公告' } },
      { path: 'feedback', name: 'Feedback', component: () => import('./views/FeedbackView.vue'), meta: { title: '意见反馈' } },
      { path: 'desktop-releases', name: 'DesktopReleases', component: () => import('./views/DesktopReleasesView.vue'), meta: { title: '客户端版本' } },
      { path: 'background-tasks', name: 'BackgroundTasks', component: () => import('./views/BackgroundTasksView.vue'), meta: { title: '后台任务' } },
      { path: 'account', name: 'Account', component: () => import('./views/AccountView.vue'), meta: { title: '账号安全' } },
    ] },
    { path: '/:pathMatch(.*)*', redirect: '/overview' },
  ],
});
router.beforeEach(to => {
  if (!session.value && to.name !== 'Login') return { name: 'Login', query: { redirect: to.fullPath } };
  if (session.value && to.name === 'Login') return '/overview';
  return true;
});
watch(session, value => { if (!value && router.currentRoute.value.name !== 'Login') router.replace({ name: 'Login' }); });
