import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

import type { Block } from '@/lib/prompt/types';

import { blockSchema } from './block.schema';

const { ObjectId } = Schema.Types;

/**
 * PromptVersion 快照（PLAN §4.3.6 / §4.5）。
 *
 * M3 起内容字段按快照写入；2026-12-22 起允许 owner/editor 就地编辑快照
 * （PATCH /versions/:versionId，不触碰模板/latest，不新增版本）。
 * 归属、版本号、来源与创建信息保持不可变；删除仍是软删除。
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
  /** 快照内容乐观锁版本号，从 1 开始；仅在编辑快照时 +1。 */
  rev: number;
  /** 最近一次编辑快照时间；null 表示原始快照。 */
  updatedAt: Date | null;
  /** 软删除标记（PLAN §4.5）。 */
  deletedAt: Date | null;
}

const promptVersionSchema = new Schema<IPromptVersion>(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true, immutable: true },
    templateId: { type: ObjectId, ref: 'PromptTemplate', required: true, immutable: true },
    versionNo: { type: Number, required: true, immutable: true },
    blocks: { type: [blockSchema], required: true },
    values: { type: Map, of: String, default: {} },
    compiledText: { type: String, required: true, maxlength: 65536 },
    contentHash: { type: String, required: true },
    charCount: { type: Number, required: true },
    source: { type: String, enum: ['copy'], default: 'copy', immutable: true },
    createdBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
    createdAt: { type: Date, default: Date.now, immutable: true },
    rev: { type: Number, default: 1 },
    updatedAt: { type: Date, default: null },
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
