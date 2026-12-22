/**
 * 工作台前端使用的最小 DTO 视图（与 lib/api/dto.ts 的 JSON 结构一致）。
 * 仅类型：不把任何服务端运行时模块带进客户端 bundle。
 */

export type Role = 'owner' | 'editor' | 'viewer';

export type PromptSort = 'updatedAt' | 'copyCount' | 'title' | 'manual';
export type PromptScope = 'children' | 'self';

export type CategoryNode = {
  id: string;
  parentId: string | null;
  name: string;
  path: string;
  depth: number;
  sortOrder: number;
  templateCount: number;
  children: CategoryNode[];
};

export type PromptSummary = {
  id: string;
  categoryId: string;
  title: string;
  description: string;
  tags: string[];
  status: string;
  sortOrder?: number;
  rev: number;
  lastVersionNo: number;
  copyCount: number;
  lastCopiedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type BlankInput = 'short' | 'long' | 'select';

export type PromptBlock =
  | { id?: string; type: 'text'; text: string }
  | {
      id?: string;
      type: 'blank';
      key: string;
      label: string;
      hint?: string;
      input: BlankInput;
      options?: string[];
      required: boolean;
      maxLength?: number;
      defaultValue?: string;
    };

export type PromptDetail = PromptSummary & {
  blocks: PromptBlock[];
  rawTemplate: string;
  versionCounter: number;
};

export type PromptListResponse = {
  items: PromptSummary[];
  nextCursor: string | null;
};

export type VersionSummary = {
  id: string;
  templateId: string;
  versionNo: number;
  charCount: number;
  /** 该快照被存档命中的次数（含去重命中）。 */
  useCount?: number;
  /** 快照内容乐观锁版本号（编辑快照 PATCH 使用）。 */
  rev?: number;
  createdAt: string | null;
  updatedAt?: string | null;
  createdBy: string | null;
};

export type VersionListResponse = {
  items: VersionSummary[];
  nextCursor: string | null;
};

export type VersionDetail = VersionSummary & {
  blocks: PromptBlock[];
  values: Record<string, string>;
  compiledText: string;
  contentHash: string;
  source: string;
};

export type CopyVersionInfo = {
  id: string;
  versionNo: number;
  createdAt: string | null;
  charCount: number;
};

export type CopyResponse = {
  deduped: boolean;
  copyCount: number;
  copyId: string;
  version: CopyVersionInfo;
  charCount: number;
  softLimitReached: boolean;
  replayed?: boolean;
  dedupeOfVersionNo?: number;
};

export type UserInfo = {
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

export type WorkspaceItem = {
  id: string;
  name: string;
  slug: string;
  role: Role;
};

export type MeResponse = {
  user: UserInfo;
  workspaces: WorkspaceItem[];
  preferences: { theme: string; bodySize: number };
};

export type WorkspaceInfo = {
  id: string;
  name: string;
  slug: string;
};
