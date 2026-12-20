/**
 * 模型注册表（PLAN §4.3）。
 *
 * 只导出 7 个 M1 模型；`PromptDraft` 是 M3 可选增强，未在 M1 建立。
 * 统一从 `@/lib/db/models` 导入，避免各处重复 `mongoose.model(...)`。
 */
export { User } from './user';
export type { IUser } from './user';

export { Workspace } from './workspace';
export type { IWorkspace, IWorkspaceSettings } from './workspace';

export { Membership } from './membership';
export type { IMembership } from './membership';

export { Category } from './category';
export type { ICategory } from './category';

export { PromptTemplate } from './prompt-template';
export type { IPromptTemplate } from './prompt-template';

export { PromptVersion } from './prompt-version';
export type { IPromptVersion } from './prompt-version';

export { CopyEvent } from './copy-event';
export type { ICopyEvent } from './copy-event';

export { blockSchema } from './block.schema';
