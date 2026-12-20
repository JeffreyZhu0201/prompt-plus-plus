import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

const { ObjectId } = Schema.Types;

export interface ICategory {
  workspaceId: typeof ObjectId;
  parentId: typeof ObjectId | null;
  name: string;
  /** 物化路径，如 `root/写作/公众号`。 */
  path: string;
  /** 0–2（最多 3 层）。 */
  depth: number;
  sortOrder: number;
  templateCount: number;
  createdBy: typeof ObjectId | null;
  updatedBy: typeof ObjectId | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<ICategory>(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
    parentId: { type: ObjectId, ref: 'Category', default: null },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
    path: { type: String, required: true },
    depth: { type: Number, required: true, min: 0, max: 2 },
    sortOrder: { type: Number, default: 0 },
    templateCount: { type: Number, default: 0 },
    createdBy: { type: ObjectId, ref: 'User', default: null },
    updatedBy: { type: ObjectId, ref: 'User', default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: 'categories',
    timestamps: true,
    versionKey: false,
    autoIndex: false,
  },
);

categorySchema.index(
  { workspaceId: 1, parentId: 1, sortOrder: 1 },
  { name: 'categories_workspace_parent_sort' },
);
categorySchema.index({ workspaceId: 1, path: 1 }, { name: 'categories_workspace_path' });
// 软删除后允许重建同名分类（PLAN §4.4）
categorySchema.index(
  { workspaceId: 1, parentId: 1, name: 1 },
  {
    unique: true,
    name: 'categories_workspace_parent_name_unique',
    partialFilterExpression: { deletedAt: null },
  },
);

export const Category: Model<ICategory> =
  (mongoose.models.Category as Model<ICategory> | undefined) ??
  mongoose.model<ICategory>('Category', categorySchema);
