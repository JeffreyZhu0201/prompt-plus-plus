import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

import type { Block } from '@/lib/prompt/types';

import { blockSchema } from './block.schema';

const { ObjectId } = Schema.Types;

/**
 * PromptVersion 是不可变快照（PLAN §4.3.6 / §4.5）。
 *
 * 模型层不提供 update/delete 路径；字段全部 `immutable: true`，
 * 只有 `PromptVersion.create()` 一条写入路径。MVP 的 source 只有 `copy`。
 */
export interface IPromptVersion {
  workspaceId: typeof ObjectId;
  templateId: typeof ObjectId;
  versionNo: number;
  blocks: Block[];
  values: Map<string, string>;
  compiledText: string;
  contentHash: string;
  charCount: number;
  source: 'copy';
  createdBy: typeof ObjectId;
  createdAt: Date;
  /** 软删除标记（PLAN §4.5）；内容字段仍不可变。 */
  deletedAt: Date | null;
}

const promptVersionSchema = new Schema<IPromptVersion>(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true, immutable: true },
    templateId: { type: ObjectId, ref: 'PromptTemplate', required: true, immutable: true },
    versionNo: { type: Number, required: true, immutable: true },
    blocks: { type: [blockSchema], required: true, immutable: true },
    values: { type: Map, of: String, default: {} },
    compiledText: { type: String, required: true, maxlength: 65536, immutable: true },
    contentHash: { type: String, required: true, immutable: true },
    charCount: { type: Number, required: true, immutable: true },
    source: { type: String, enum: ['copy'], default: 'copy', immutable: true },
    createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
    createdAt: { type: Date, default: Date.now, immutable: true },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: 'promptversions',
    timestamps: false,
    versionKey: false,
    autoIndex: false,
    // 不可变模型：禁止经 save()/update 修改已有文档
    strict: true,
  },
);

// 版本编号永不复用：唯一索引不排除软删除版本（PLAN §4.4）
promptVersionSchema.index(
  { templateId: 1, versionNo: 1 },
  { unique: true, name: 'promptversions_template_version_unique' },
);
promptVersionSchema.index(
  { templateId: 1, createdAt: -1 },
  { name: 'promptversions_template_created' },
);
promptVersionSchema.index(
  { templateId: 1, contentHash: 1 },
  { name: 'promptversions_template_hash' },
);
promptVersionSchema.index(
  { templateId: 1, deletedAt: 1, createdAt: -1 },
  { name: 'promptversions_template_deleted_created' },
);

export const PromptVersion: Model<IPromptVersion> =
  (mongoose.models.PromptVersion as Model<IPromptVersion> | undefined) ??
  mongoose.model<IPromptVersion>('PromptVersion', promptVersionSchema);
