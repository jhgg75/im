import { ref } from 'vue';
export interface AdministratorSession {
  userId: string; username: string; nickname: null | string; token: string; expiresAt: string;
}
const key = 'im-admin-session';
let expiry: ReturnType<typeof setTimeout> | undefined;
function read(): AdministratorSession | null {
  try {
    const value: AdministratorSession | null = JSON.parse(sessionStorage.getItem(key) || 'null');
    return value?.token && Date.parse(value.expiresAt) > Date.now() ? value : null;
  } catch { return null; }
}
export const session = ref(read());
export const sessionNotice = ref('');
export function endSession(notice = '') {
  session.value = null; sessionNotice.value = notice; clearTimeout(expiry);
  try { sessionStorage.removeItem(key); } catch { /* In-memory state is already cleared. */ }
}
function schedule() {
  clearTimeout(expiry);
  if (session.value) expiry = setTimeout(() => endSession('会话已过期，请重新登录'), Math.max(0, Date.parse(session.value.expiresAt) - Date.now()));
}
export function beginSession(value: AdministratorSession) {
  session.value = value; sessionNotice.value = '';
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Keep the current tab usable. */ }
  schedule();
}
schedule();
