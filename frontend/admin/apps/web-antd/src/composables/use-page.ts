import { onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import type { Page, Query } from '../api';
export function usePage<T>(fetcher: (query: Query, signal: AbortSignal) => Promise<Page<T>>, filters: () => Query = () => ({})) {
  const rows = shallowRef<T[]>([]), total = ref(0), page = ref(1), pageSize = ref(10), loading = ref(false), error = ref('');
  let pending: AbortController | undefined;
  async function load(quiet = false) {
    pending?.abort(); const current = new AbortController(); pending = current;
    if (quiet !== true) loading.value = true;
    error.value = '';
    try {
      const data = await fetcher({ ...filters(), pageNumber: page.value, pageSize: pageSize.value }, current.signal);
      if (current.signal.aborted) return;
      const last = Math.max(1, Math.ceil(data.totalCount / pageSize.value));
      if (page.value > last) { page.value = last; await load(); return; }
      rows.value = data.items; total.value = data.totalCount;
    } catch (failure) { if (!current.signal.aborted) error.value = failure instanceof Error ? failure.message : '加载失败，请重试'; }
    finally { if (pending === current) loading.value = false; }
  }
  function search() { page.value = 1; void load(); }
  function paginate(current: number, size: number) { page.value = size !== pageSize.value ? 1 : current; pageSize.value = size; void load(); }
  onMounted(load); onScopeDispose(() => pending?.abort());
  return { rows, total, page, pageSize, loading, error, load, search, paginate };
}
