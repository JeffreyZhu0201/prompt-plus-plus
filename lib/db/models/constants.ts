/**
 * 数据层共享常量（PLAN §4.3）。
 *
 * 枚举值必须与 PLAN 保持一致，前端与 API 都从这里取，避免漂移。
 */

export const AVATAR_COLORS = ['clay', 'sage', 'slate', 'sand', 'rose', 'moss'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

export const BODY_SIZES = [13, 14, 16] as const;
export type BodySize = (typeof BODY_SIZES)[number];

export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const WORKSPACE_PLANS = ['free', 'pro'] as const;
export type WorkspacePlan = (typeof WORKSPACE_PLANS)[number];

export const ROLES = ['owner', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const PROMPT_STATUSES = ['draft', 'active', 'archived'] as const;
export type PromptStatus = (typeof PROMPT_STATUSES)[number];

export const BLANK_INPUTS = ['short', 'long', 'select'] as const;
export type BlankInput = (typeof BLANK_INPUTS)[number];

export const BLOCK_TYPES = ['text', 'blank'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/** 空位 key 规则（PLAN §4.3.5 / §6.5）：2–24 字符，字母开头。 */
export const BLANK_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{1,23}$/;

/** 分类物化路径分隔符。 */
export const CATEGORY_PATH_SEPARATOR = '/';
