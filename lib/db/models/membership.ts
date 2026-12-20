import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

import { ROLES } from './constants';
import type { Role } from './constants';

const { ObjectId } = Schema.Types;

export interface IMembership {
  workspaceId: typeof ObjectId;
  userId: typeof ObjectId;
  role: Role;
  invitedBy: typeof ObjectId | null;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const membershipSchema = new Schema<IMembership>(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ROLES, required: true },
    invitedBy: { type: ObjectId, ref: 'User', default: null },
    joinedAt: { type: Date, default: Date.now },
  },
  {
    collection: 'memberships',
    timestamps: true,
    versionKey: false,
    autoIndex: false,
  },
);

membershipSchema.index(
  { userId: 1, workspaceId: 1 },
  { unique: true, name: 'memberships_user_workspace_unique' },
);
membershipSchema.index({ workspaceId: 1, role: 1 }, { name: 'memberships_workspace_role' });

export const Membership: Model<IMembership> =
  (mongoose.models.Membership as Model<IMembership> | undefined) ??
  mongoose.model<IMembership>('Membership', membershipSchema);
