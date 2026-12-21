'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import {
  BODY_SIZE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  applyBodySize,
  applyThemeChoice,
  isBodySizeChoice,
  isThemeChoice,
} from '@/lib/appearance';
import { meQueryOptions } from '@/lib/query/client';

/**
 * 把账号偏好同步到首帧脚本读取的 localStorage（仅在本地尚无记录时）。
 * 这样新设备登录后也能沿用 `/me` 中保存的主题与字号，同时不覆盖本机正在使用的选择。
 */
export function AppearanceSync() {
  const me = useQuery(meQueryOptions());

  useEffect(() => {
    const preferences = me.data?.preferences;
    if (!preferences) return;
    try {
      if (
        window.localStorage.getItem(THEME_STORAGE_KEY) === null &&
        isThemeChoice(preferences.theme)
      ) {
        applyThemeChoice(preferences.theme);
      }
      if (
        window.localStorage.getItem(BODY_SIZE_STORAGE_KEY) === null &&
        isBodySizeChoice(preferences.bodySize)
      ) {
        applyBodySize(preferences.bodySize);
      }
    } catch {
      // 隐私模式：忽略
    }
  }, [me.data?.preferences]);

  return null;
}
