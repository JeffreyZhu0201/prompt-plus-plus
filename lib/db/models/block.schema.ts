import { Schema } from 'mongoose';

import { BLANK_INPUTS, BLOCK_TYPES } from './constants';

/**
 * PromptTemplate / PromptVersion 共用的嵌入式 Block（PLAN §4.3.5）。
 *
 * Block 内嵌而不独立建集合：模板与空位永远一起读取，上限 50 个空位，
 * 单文档原子更新即可；独立集合会引入 join 与排序一致性问题。
 */
export const blockSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, required: true, enum: BLOCK_TYPES },

    // text block
    text: { type: String },

    // blank block
    key: { type: String },
    label: { type: String },
    hint: { type: String },
    input: { type: String, enum: BLANK_INPUTS },
    options: { type: [String] },
    required: { type: Boolean },
    maxLength: { type: Number },
    defaultValue: { type: String },
  },
  { _id: false, versionKey: false },
);
