import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

import type { Block } from '@/lib/prompt/types';

import { blockSchema } from './block.schema';
import { PROMPT_STATUSES } from './constants';
import type { PromptStatus } from './constants';

const { ObjectId } = Schema.Types;

export interface IPromptTemplate {
  workspaceId: typeof ObjectId;
  categoryId: typeof ObjectId;
  title: string;
  description: string;
  /** 规范数据源，有序；≤200 个 block，其中 blank ≤50。 */
  blocks: Block[];
  /** 由 blocks 生成的文本镜像，≤32,768 字符；编辑模式以此为准。 */
  rawTemplate: string;
  tags: string[];
  status: PromptStatus;
  /** 同分类内手动排序序号（越小越靠前；sort=manual 使用）。 */
  sortOrder: number;
  /** 乐观锁业务版本号，从 1 开始。 */
  rev: number;
  /** 版本号分配器，只增。 */
  versionCounter: number;
  lastVersionNo: number;
  copyCount: number;
  lastCopiedAt: Date | null;
  createdBy: typeof ObjectId | null;
  updatedBy: typeof ObjectId | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const promptTemplateSchema = new Schema<IPromptTemplate>(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
    categoryId: { type: ObjectId, ref: 'Category', required: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    description: { type: String, default: '', maxlength: 280 },
    blocks: { type: [blockSchema], default: [] },
    rawTemplate: { type: String, default: '' },
    tags: { type: [String], default: [] },
    status: { type: String, enum: PROMPT_STATUSES, default: 'active' },
    sortOrder: { type: Number, default: 0 },
    rev: { type: Number, default: 1 },
    versionCounter: { type: Number, default: 0 },
    lastVersionNo: { type: Number, default: 0 },
    copyCount: { type: Number, default: 0 },
    lastCopiedAt: { type: Date, default: null },
    createdBy: { type: ObjectId, ref: 'User', default: null },
    updatedBy: { type: ObjectId, ref: 'User', default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: 'prompttemplates',
    timestamps: true,
    versionKey: false,
    autoIndex: false,
  },
);

promptTemplateSchema.index(
  { workspaceId: 1, categoryId: 1, updatedAt: -1 },
  { name: 'prompttemplates_workspace_category_updated' },
);
promptTemplateSchema.index(
  { workspaceId: 1, status: 1, updatedAt: -1 },
  { name: 'prompttemplates_workspace_status_updated' },
);
promptTemplateSchema.index(
  { workspaceId: 1, categoryId: 1, sortOrder: 1, _id: 1 },
  { name: 'prompttemplates_workspace_category_sort' },
);
promptTemplateSchema.index(
  { workspaceId: 1, title: 1 },
  { name: 'prompttemplates_workspace_title' },
);
promptTemplateSchema.index(
  { title: 'text', description: 'text' },
  { name: 'prompttemplates_search', weights: { title: 3, description: 1 } },
);

export const PromptTemplate: Model<IPromptTemplate> =
  (mongoose.models.PromptTemplate as Model<IPromptTemplate> | undefined) ??
  mongoose.model<IPromptTemplate>('PromptTemplate', promptTemplateSchema);
