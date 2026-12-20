import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

import { WORKSPACE_PLANS } from './constants';
import type { WorkspacePlan } from './constants';

const { ObjectId } = Schema.Types;

export interface IWorkspaceSettings {
  defaultCategoryId: typeof ObjectId | null;
}

export interface IWorkspace {
  name: string;
  slug: string;
  ownerId: typeof ObjectId;
  plan: WorkspacePlan;
  isPersonal: boolean;
  settings: IWorkspaceSettings;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const workspaceSettingsSchema = new Schema<IWorkspaceSettings>(
  {
    defaultCategoryId: { type: ObjectId, ref: 'Category', default: null },
  },
  { _id: false, versionKey: false },
);

const workspaceSchema = new Schema<IWorkspace>(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
    slug: {
      type: String,
      required: true,
      trim: true,
      match: /^[a-z0-9-]{3,32}$/,
    },
    ownerId: { type: ObjectId, ref: 'User', required: true },
    plan: { type: String, enum: WORKSPACE_PLANS, default: 'free' },
    isPersonal: { type: Boolean, default: true },
    settings: { type: workspaceSettingsSchema, default: () => ({ defaultCategoryId: null }) },
    archivedAt: { type: Date, default: null },
  },
  {
    collection: 'workspaces',
    timestamps: true,
    versionKey: false,
    autoIndex: false,
  },
);

workspaceSchema.index({ slug: 1 }, { unique: true, name: 'workspaces_slug_unique' });

export const Workspace: Model<IWorkspace> =
  (mongoose.models.Workspace as Model<IWorkspace> | undefined) ??
  mongoose.model<IWorkspace>('Workspace', workspaceSchema);
