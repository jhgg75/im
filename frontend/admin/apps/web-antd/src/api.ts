import { RequestClient, isAxiosError } from '@vben/request';
import type { AxiosResponse } from '@vben/request';
import { endSession, session } from './session';
import type { AdministratorSession } from './session';
export interface Page<T> { items: T[]; totalCount: number; totalPages: number; pageNumber: number; pageSize: number }
export interface User { id: string; username: string; nickname: null | string; createdAt: string; lastSeenAt: null | string; permanentlySuspended: boolean; suspendedUntil: null | string; suspensionReason: null | string; isAdministrator: boolean; isOnline: boolean; isExternalAccount: boolean; registrationSource: 'github' | 'gitee' | 'password' }
export interface Group { id: string; title: null | string; creator: null | string; memberCount: number; createdAt: string; isAdministrativelyRestricted: boolean; isPermanentlyRestricted: boolean; administrativeRestrictionUntil: null | string; administrativeRestrictionReason: null | string }
export interface Announcement { id: string; revision: string; title: string; content: string; isPublished: boolean; createdAt: string; updatedAt: string; publishedAt: null | string }
export interface AnnouncementContent { title: string; content: string }
export interface OverviewActivityDay { date: string; users: number; groups: number; messages: number }
export interface Overview { users: number; groups: number; messages: number; activity?: OverviewActivityDay[] }
export interface ChatRetentionSettings { enabled: boolean; retentionDays: number; batchSize: number; batchDelayMilliseconds: number; revision: string; nextRunAtUtc: string; purgedBeforeUtc: null | string; isRunning: boolean; lastStartedAtUtc: null | string; lastFinishedAtUtc: null | string; deletedMessageCount: number; completedBatchCount: number; lastError: null | string }
export type ChatRetentionConfiguration = Pick<ChatRetentionSettings, 'enabled' | 'retentionDays' | 'batchSize' | 'batchDelayMilliseconds' | 'revision'>;
export interface Feedback { id: string; username: string; nickname: null | string; content: string; clientVersion: string; status: number; adminNote: string; revision: string; createdAt: string }
export interface Release { id: string; version: string; notes: string; isPublished: boolean; wasPublished: boolean; publishedAt: null | string; installerName: string; installerSize: number; blockmapSize: number }
export interface Result { success: boolean; message: string }
export type Query = Record<string, boolean | number | string>;
export interface UserFilters { isOnline?: boolean; accountStatus?: 'normal' | 'temporary' | 'permanent'; registrationSource?: User['registrationSource'] }
interface Envelope<T> { success?: boolean; data?: T; message?: string; error?: { message?: string; validationErrors?: { message: string }[] } }
const client = new RequestClient({ baseURL: '/api/admin', timeout: 30_000 });
function failure(status: number, payload: Envelope<unknown> | undefined, anonymous: boolean) {
  const messages: Record<number, string> = { 401: anonymous ? '账号或密码错误，或该账号没有后台访问权限' : '会话已失效，请重新登录', 403: '此账号没有管理台访问权限', 429: '操作过于频繁，请稍后重试' };
  return new Error(payload?.message || payload?.error?.validationErrors?.[0]?.message || payload?.error?.message || messages[status] || '操作未完成，请重试');
}
client.addResponseInterceptor({
  fulfilled: response => response,
  rejected: (error: unknown) => {
    if (isAxiosError<Envelope<unknown>>(error)) {
      if (error.code === 'ERR_CANCELED') return Promise.reject(error);
      const anonymous = error.config?.url === '/auth/login';
      const result = failure(error.response?.status || 0, error.response?.data, anonymous);
      if (!anonymous && [401,403].includes(error.response?.status || 0) && error.config?.headers.Authorization === `Bearer ${session.value?.token}`) endSession(result.message);
      return Promise.reject(result);
    }
    return Promise.reject(error);
  },
});
async function request<T>(path: string, options: { method?: string; body?: object; signal?: AbortSignal; anonymous?: boolean; timeout?: number } = {}): Promise<T> {
  const token = options.anonymous ? null : session.value?.token;
  const response = await client.request<AxiosResponse<Envelope<T>>>(path, {
    method: options.method || 'GET', signal: options.signal, data: options.body, timeout: options.timeout,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.body instanceof FormData ? { 'Content-Type': undefined } : {}) },
  });
  if (response.data.success && response.data.data !== undefined) return response.data.data;
  throw failure(response.status, response.data, !!options.anonymous);
}
const query = (values: Query) => new URLSearchParams(Object.entries(values).map(([k,v]) => [k, String(v)]));
const userPath = (id: string) => `/users/${encodeURIComponent(id)}`;
const announcementPath = (id: string) => `/announcements/${encodeURIComponent(id)}`;
export const administration = {
  login: (body: { username: string; password: string }) => request<AdministratorSession>('/auth/login', { method: 'POST', body, anonymous: true }),
  overview: (signal?: AbortSignal) => request<Overview>('/overview', { signal }),
  chatRetention: (signal?: AbortSignal) => request<ChatRetentionSettings>('/background-tasks/chat-retention', { signal }),
  configureChatRetention: (body: ChatRetentionConfiguration) => request<ChatRetentionSettings>('/background-tasks/chat-retention', { method: 'PUT', body }),
  users: (filters: Query & UserFilters, signal: AbortSignal) => request<Page<User>>(`/users?${query(filters)}`, { signal }),
  groups: (filters: Query, signal: AbortSignal) => request<Page<Group>>(`/groups?${query(filters)}`, { signal }),
  dissolveGroup: (id: string) => request<Result>(`/groups/${encodeURIComponent(id)}/dissolve`, { method: 'POST' }),
  restrictGroup: (id: string, body: { mode: 'none' | 'temporary' | 'permanent'; hours: null | number; reason: null | string }) => request<Result>(`/groups/${encodeURIComponent(id)}/restriction`, { method: 'PUT', body }),
  rename: (kind: 'groups' | 'users', id: string, name: string) => request<Result>(`/${kind}/${encodeURIComponent(id)}/${kind === 'users' ? 'nickname' : 'title'}`, { method: 'PUT', body: { name } }),
  suspend: (id: string, body: { mode: string; hours: null | number; reason: null | string }) => request<Result>(`${userPath(id)}/suspension`, { method: 'PUT', body }),
  resetPassword: (id: string, newPassword: string, confirmPassword: string) => request<Result>(`${userPath(id)}/password`, { method: 'PUT', body: { newPassword, confirmPassword } }),
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) => request<Result>('/account/password', { method: 'PUT', body: { currentPassword, newPassword, confirmPassword } }),
  feedback: (filters: Query, signal: AbortSignal) => request<Page<Feedback>>(`/feedback?${query(filters)}`, { signal }),
  handleFeedback: (id: string, body: { status: number; adminNote: string; revision: string }) => request<{ success: boolean }>(`/feedback/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  announcements: (filters: Query, signal: AbortSignal) => request<Page<Announcement>>(`/announcements?${query(filters)}`, { signal }),
  createAnnouncement: (body: AnnouncementContent) => request<Announcement>('/announcements', { method: 'POST', body }),
  editAnnouncement: (id: string, body: AnnouncementContent & { revision: string }) => request<Announcement>(announcementPath(id), { method: 'PUT', body }),
  publishAnnouncement: (id: string, body: { isPublished: boolean; revision: string }) => request<Announcement>(`${announcementPath(id)}/publication`, { method: 'PUT', body }),
  deleteAnnouncement: (id: string, revision: string) => request<Result>(`${announcementPath(id)}?${query({ revision })}`, { method: 'DELETE' }),
  releases: (filters: Query, signal: AbortSignal) => request<Page<Release>>(`/desktop-releases?${query(filters)}`, { signal }),
  createRelease: (body: { version: string; notes: string }) => request<Release>('/desktop-releases', { method: 'POST', body }),
  uploadRelease: (id: string, kind: 'blockmap' | 'installer', file: File, signal: AbortSignal) => {
    const body = new FormData(); body.append('file', file);
    return request<Release>(`/desktop-releases/${encodeURIComponent(id)}/artifacts/${kind}`, { method: 'POST', body, signal, timeout: 600_000 });
  },
  publishRelease: (id: string) => request<Release>(`/desktop-releases/${encodeURIComponent(id)}/publish`, { method: 'POST' }),
  withdrawRelease: (id: string) => request<Release>(`/desktop-releases/${encodeURIComponent(id)}/withdraw`, { method: 'POST' }),
};
