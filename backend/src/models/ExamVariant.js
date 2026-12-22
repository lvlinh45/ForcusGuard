const mongoose = require('mongoose');
const { questionItemSchema } = require('./QuestionBank');

/** Mỗi mã đề là một bộ câu hỏi riêng, do quản trị viên nạp thủ công (101, 102, ...). */
const examVariantSchema = new mongoose.Schema({
    room_code: { type: String, required: true, uppercase: true, trim: true },
    code: { type: String, required: true, trim: true },
    title: { type: String, default: '', trim: true },
    filename: { type: String, default: '', trim: true },
    format: { type: String, default: '', trim: true },
    questions: { type: [questionItemSchema], default: [] },
    shuffle_options: { type: Boolean, default: true },
    created_at: { type: String, default: '' }
}, { timestamps: true });

examVariantSchema.index({ room_code: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('ExamVariant', examVariantSchema);
