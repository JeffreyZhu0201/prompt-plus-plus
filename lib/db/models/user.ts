import mongoose, { Schema } from 'mongoose';
import type { Model } from 'mongoose';

import { AVATAR_COLORS, BODY_SIZES, THEMES, USER_STATUSES } from './constants';
import type { AvatarColor, BodySize, Theme, UserStatus } from './constants';

export interface IUser {
  email: string;
  passwordHash: string;
  name: string;
  avatarColor: AvatarColor;
  locale: string;
  theme: Theme;
  bodySize: BodySize;
  status: UserStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    // 永不出现在查询结果里，除非显式 select('+passwordHash')
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
    avatarColor: { type: String, enum: AVATAR_COLORS, default: 'slate' },
    locale: { type: String, default: 'zh-CN' },
    theme: { type: String, enum: THEMES, default: 'system' },
    bodySize: { type: Number, enum: BODY_SIZES, default: 14 },
    status: { type: String, enum: USER_STATUSES, default: 'active' },
    lastLoginAt: { type: Date, default: null },
  },
  {
    collection: 'users',
    timestamps: true,
    versionKey: false,
    autoIndex: false,
  },
);

userSchema.index({ email: 1 }, { unique: true, name: 'users_email_unique' });

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser> | undefined) ?? mongoose.model<IUser>('User', userSchema);
