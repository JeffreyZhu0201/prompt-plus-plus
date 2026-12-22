import type { PromptScope, PromptSort } from '@/lib/workbench/types';

/**
 * 工作台 URL 状态（PLAN §2.3）。
 *
 * 基础参数：`c` 分类、`p` 模板、`v` 版本预览（M3）。
 * M2 追加的可分享状态：`q` 搜索词、`sort` 排序、`scope=self` 仅当前分类。
 * 缺省值不写进 URL，保持地址简短。
 */
export type WorkbenchUrlState = {
  c: string | null;
  p: string | null;
  v: string | null;
  q: string;
  sort: PromptSort;
  scope: PromptScope;
};

export type WorkbenchQueryPatch = Partial<WorkbenchUrlState>;

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const SORTS: readonly PromptSort[] = ['updatedAt', 'copyCount', 'title', 'manual'];

export const SORT_OPTIONS: ReadonlyArray<{ value: PromptSort; label: string }> = [
  { value: 'updatedAt', label: '最近更新' },
  { value: 'copyCount', label: '最近复制' },
  { value: 'title', label: '标题 A→Z' },
  { value: 'manual', label: '手动排序' },
];

export const SORT_ORDER: Record<PromptSort, 'asc' | 'desc'> = {
  updatedAt: 'desc',
  copyCount: 'desc',
  title: 'asc',
  manual: 'asc',
};

export const DEFAULT_URL_STATE: WorkbenchUrlState = {
  c: null,
  p: null,
  v: null,
  q: '',
  sort: 'updatedAt',
  scope: 'children',
};

export function isValidObjectId(value: string | null | undefined): value is string {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

function firstValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function parseWorkbenchUrl(
  input: URLSearchParams | Record<string, string | string[] | undefined>,
): WorkbenchUrlState {
  const read = (key: string): string => {
    if (input instanceof URLSearchParams) return input.get(key) ?? '';
    return firstValue(input[key]);
  };

  const rawC = read('c');
  const rawP = read('p');
  const rawV = read('v');
  const rawSort = read('sort');
  const rawScope = read('scope');

  return {
    c: isValidObjectId(rawC) ? rawC : null,
    p: isValidObjectId(rawP) ? rawP : null,
    v: isValidObjectId(rawV) ? rawV : null,
    q: read('q').slice(0, 200),
    sort: (SORTS as readonly string[]).includes(rawSort) ? (rawSort as PromptSort) : 'updatedAt',
    scope: rawScope === 'self' ? 'self' : 'children',
  };
}

/** 生成 `?a=…`；没有参数时返回空串。 */
export function buildWorkbenchSearch(state: WorkbenchUrlState): string {
  const params = new URLSearchParams();
  if (state.c) params.set('c', state.c);
  if (state.p) params.set('p', state.p);
  if (state.v) params.set('v', state.v);
  if (state.q) params.set('q', state.q);
  if (state.sort !== 'updatedAt') params.set('sort', state.sort);
  if (state.scope !== 'children') params.set('scope', state.scope);
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function workbenchHref(basePath: string, state: WorkbenchUrlState): string {
  return `${basePath}${buildWorkbenchSearch(state)}`;
}

export function sameWorkbenchState(a: WorkbenchUrlState, b: WorkbenchUrlState): boolean {
  return (
    a.c === b.c &&
    a.p === b.p &&
    a.v === b.v &&
    a.q === b.q &&
    a.sort === b.sort &&
    a.scope === b.scope
  );
}

export function patchWorkbenchUrl(
  state: WorkbenchUrlState,
  patch: WorkbenchQueryPatch,
): WorkbenchUrlState {
  return { ...state, ...patch };
}

/** 排序对应的 API 查询参数（默认字段与方向）。 */
export function sortQuery(sort: PromptSort): { sort: PromptSort; order: 'asc' | 'desc' } {
  return { sort, order: SORT_ORDER[sort] };
}
