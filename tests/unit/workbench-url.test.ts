import { describe, expect, it } from 'vitest';

import {
  DEFAULT_URL_STATE,
  buildWorkbenchSearch,
  parseWorkbenchUrl,
  patchWorkbenchUrl,
  sameWorkbenchState,
  sortQuery,
  workbenchHref,
} from '@/lib/workbench/url-state';

const ID_A = '6650f1c2a1b2c3d4e5f60111';
const ID_B = '6650f1c2a1b2c3d4e5f60222';

describe('workbench URL state (PLAN §2.3)', () => {
  it('parses valid c/p/v, q, sort and scope', () => {
    const state = parseWorkbenchUrl(
      new URLSearchParams(`c=${ID_A}&p=${ID_B}&q=周报&sort=copyCount&scope=self`),
    );
    expect(state).toEqual({
      c: ID_A,
      p: ID_B,
      v: null,
      q: '周报',
      sort: 'copyCount',
      scope: 'self',
    });
  });

  it('drops malformed ids and falls back to defaults', () => {
    const state = parseWorkbenchUrl(
      new URLSearchParams('c=not-an-id&p=123&sort=random&scope=unknown&q='),
    );
    expect(state).toEqual(DEFAULT_URL_STATE);
  });

  it('limits q to 200 characters and accepts array search params', () => {
    const state = parseWorkbenchUrl({ c: [ID_A], q: 'x'.repeat(300), sort: ['title'] });
    expect(state.c).toBe(ID_A);
    expect(state.q).toHaveLength(200);
    expect(state.sort).toBe('title');
    expect(state.scope).toBe('children');
  });

  it('omits default values when building the query string', () => {
    expect(buildWorkbenchSearch(DEFAULT_URL_STATE)).toBe('');
    const search = buildWorkbenchSearch({
      c: ID_A,
      p: ID_B,
      v: null,
      q: '周报 生成',
      sort: 'title',
      scope: 'self',
    });
    expect(search).toContain(`c=${ID_A}`);
    expect(search).toContain(`p=${ID_B}`);
    expect(search).toContain('q=%E5%91%A8%E6%8A%A5+%E7%94%9F%E6%88%90');
    expect(search).toContain('sort=title');
    expect(search).toContain('scope=self');
    expect(search).not.toContain('v=');
  });

  it('round-trips through parseWorkbenchUrl', () => {
    const state = {
      c: ID_A,
      p: ID_B,
      v: null,
      q: '提示词',
      sort: 'copyCount' as const,
      scope: 'self' as const,
    };
    expect(parseWorkbenchUrl(new URLSearchParams(buildWorkbenchSearch(state)))).toEqual(state);
  });

  it('patches state immutably and builds hrefs', () => {
    const next = patchWorkbenchUrl(DEFAULT_URL_STATE, { c: ID_A, q: 'abc' });
    expect(next.c).toBe(ID_A);
    expect(next.q).toBe('abc');
    expect(DEFAULT_URL_STATE.c).toBeNull();
    expect(workbenchHref('/w/demo', next)).toBe(`/w/demo?c=${ID_A}&q=abc`);
  });

  it('compares states semantically', () => {
    const a = { ...DEFAULT_URL_STATE, c: ID_A, q: 'x' };
    expect(sameWorkbenchState(a, { ...a })).toBe(true);
    expect(sameWorkbenchState(a, { ...a, p: ID_B })).toBe(false);
    expect(sameWorkbenchState(a, { ...a, scope: 'self' })).toBe(false);
  });

  it('maps sort to API order', () => {
    expect(sortQuery('updatedAt')).toEqual({ sort: 'updatedAt', order: 'desc' });
    expect(sortQuery('copyCount')).toEqual({ sort: 'copyCount', order: 'desc' });
    expect(sortQuery('title')).toEqual({ sort: 'title', order: 'asc' });
  });
});
