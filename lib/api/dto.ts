import type { Block, BlockContent } from '@/lib/prompt/types';

/**
 * 响应序列化白名单（PLAN §9.4）：只输出 API 需要的字段，
 * 永不返回 passwordHash、__v 或其他用户信息；ObjectId 统一转字符串。
 */

type IdLike = { toString(): string } | string;
type DateLike = Date | string | null | undefined;

function id(value: IdLike | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : value.toString();
}

function iso(value: DateLike): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export type UserLike = {
  _id: IdLike;
  email: string;
  name: string;
  avatarColor: string;
  locale: string;
  theme: string;
  bodySize: number;
  status: string;
  lastLoginAt?: DateLike;
  createdAt?: DateLike;
  updatedAt?: DateLike;
};

export type UserDto = {
  id: string;
  email: string;
  name: string;
  avatarColor: string;
  locale: string;
  theme: string;
  bodySize: number;
  status: string;
  lastLoginAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export function toUserDto(user: UserLike): UserDto {
  return {
    id: id(user._id) as string,
    email: user.email,
    name: user.name,
    avatarColor: user.avatarColor,
    locale: user.locale,
    theme: user.theme,
    bodySize: user.bodySize,
    status: user.status,
    lastLoginAt: iso(user.lastLoginAt),
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
  };
}

export type WorkspaceLike = {
  _id: IdLike;
  name: string;
  slug: string;
  plan: string;
  isPersonal: boolean;
  settings?: { defaultCategoryId?: IdLike | null };
  archivedAt?: DateLike;
  createdAt?: DateLike;
  updatedAt?: DateLike;
};

export type WorkspaceDto = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  isPersonal: boolean;
  settings: { defaultCategoryId: string | null };
  archivedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export function toWorkspaceDto(workspace: WorkspaceLike): WorkspaceDto {
  return {
    id: id(workspace._id) as string,
    name: workspace.name,
    slug: workspace.slug,
    plan: workspace.plan,
    isPersonal: workspace.isPersonal,
    settings: {
      defaultCategoryId: id(workspace.settings?.defaultCategoryId),
    },
    archivedAt: iso(workspace.archivedAt),
    createdAt: iso(workspace.createdAt),
    updatedAt: iso(workspace.updatedAt),
  };
}

export type CategoryLike = {
  _id: IdLike;
  parentId?: IdLike | null;
  name: string;
  path: string;
  depth: number;
  sortOrder: number;
  templateCount: number;
  deletedAt?: DateLike;
  createdAt?: DateLike;
  updatedAt?: DateLike;
};

export type CategoryDto = {
  id: string;
  parentId: string | null;
  name: string;
  path: string;
  depth: number;
  sortOrder: number;
  templateCount: number;
  children?: CategoryDto[];
};

export function toCategoryDto(category: CategoryLike): CategoryDto {
  return {
    id: id(category._id) as string,
    parentId: id(category.parentId),
    name: category.name,
    path: category.path,
    depth: category.depth,
    sortOrder: category.sortOrder,
    templateCount: category.templateCount,
  };
}

function toBlockDto(block: Block | BlockContent): Record<string, unknown> {
  if (block.type === 'text') {
    return {
      ...('id' in block ? { id: block.id } : {}),
      type: 'text',
      text: block.text,
    };
  }
  return {
    ...('id' in block ? { id: block.id } : {}),
    type: 'blank',
    key: block.key,
    label: block.label,
    ...(block.hint !== undefined ? { hint: block.hint } : {}),
    input: block.input,
    ...(block.options !== undefined ? { options: block.options } : {}),
    required: block.required,
    maxLength: block.maxLength,
    ...(block.defaultValue !== undefined ? { defaultValue: block.defaultValue } : {}),
  };
}

export type PromptLike = {
  _id: IdLike;
  categoryId: IdLike;
  title: string;
  description?: string;
  tags?: string[];
  status: string;
  rev: number;
  versionCounter?: number;
  lastVersionNo?: number;
  copyCount?: number;
  lastCopiedAt?: DateLike;
  blocks?: Array<Block | BlockContent>;
  rawTemplate?: string;
  createdAt?: DateLike;
  updatedAt?: DateLike;
};

export type PromptSummaryDto = {
  id: string;
  categoryId: string;
  title: string;
  description: string;
  tags: string[];
  status: string;
  rev: number;
  lastVersionNo: number;
  copyCount: number;
  lastCopiedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export function toPromptSummaryDto(prompt: PromptLike): PromptSummaryDto {
  return {
    id: id(prompt._id) as string,
    categoryId: id(prompt.categoryId) as string,
    title: prompt.title,
    description: prompt.description ?? '',
    tags: prompt.tags ?? [],
    status: prompt.status,
    rev: prompt.rev,
    lastVersionNo: prompt.lastVersionNo ?? 0,
    copyCount: prompt.copyCount ?? 0,
    lastCopiedAt: iso(prompt.lastCopiedAt),
    createdAt: iso(prompt.createdAt),
    updatedAt: iso(prompt.updatedAt),
  };
}

export type PromptDto = PromptSummaryDto & {
  blocks: Array<Record<string, unknown>>;
  rawTemplate: string;
  versionCounter: number;
};

export function toPromptDto(prompt: PromptLike): PromptDto {
  return {
    ...toPromptSummaryDto(prompt),
    blocks: (prompt.blocks ?? []).map(toBlockDto),
    rawTemplate: prompt.rawTemplate ?? '',
    versionCounter: prompt.versionCounter ?? 0,
  };
}

export type VersionLike = {
  _id: IdLike;
  templateId: IdLike;
  versionNo: number;
  charCount: number;
  createdAt?: DateLike;
  createdBy?: IdLike;
};

export type VersionSummaryDto = {
  id: string;
  templateId: string;
  versionNo: number;
  charCount: number;
  createdAt: string | null;
  createdBy: string | null;
};

export function toVersionSummaryDto(version: VersionLike): VersionSummaryDto {
  return {
    id: id(version._id) as string,
    templateId: id(version.templateId) as string,
    versionNo: version.versionNo,
    charCount: version.charCount,
    createdAt: iso(version.createdAt),
    createdBy: id(version.createdBy),
  };
}
