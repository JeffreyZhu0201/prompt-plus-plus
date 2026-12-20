import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

const { ObjectId } = Schema.Types;

/**
 * CopyEvent 只由「存档并复制」写入（PLAN §4.3.7 / Q-07）。
 * 「仅复制」不计数、不建档、不写 CopyEvent。
 */
export interface ICopyEvent {
  workspaceId: typeof ObjectId;
  templateId: typeof ObjectId;
  userId: typeof ObjectId;
  versionId: typeof ObjectId | null;
  deduped: boolean;
  contentHash: string;
  charCount: number;
  createdAt: Date;
}

const copyEventSchema = new Schema<ICopyEvent>(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
    templateId: { type: ObjectId, ref: 'PromptTemplate', required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    versionId: { type: ObjectId, ref: 'PromptVersion', default: null },
    deduped: { type: Boolean, default: false },
    contentHash: { type: String, default: '' },
    charCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  {
    collection: 'copyevents',
    timestamps: false,
    versionKey: false,
    autoIndex: false,
  },
);

copyEventSchema.index({ templateId: 1, createdAt: -1 }, { name: 'copyevents_template_created' });
copyEventSchema.index(
  { workspaceId: 1, userId: 1, createdAt: -1 },
  { name: 'copyevents_workspace_user_created' },
);

export const CopyEvent: Model<ICopyEvent> =
  (mongoose.models.CopyEvent as Model<ICopyEvent> | undefined) ??
  mongoose.model<ICopyEvent>('CopyEvent', copyEventSchema);
