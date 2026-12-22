const mongoose = require('mongoose');

// Một phát biểu trong câu Đúng/Sai (dạng mới: a) ... b) ... mỗi ý Đúng hoặc Sai)
const statementSchema = new mongoose.Schema({
    text: { type: String, default: '' },
    correct: { type: Boolean, default: false }
}, { _id: false });

const questionItemSchema = new mongoose.Schema({
    // Nội dung câu hỏi dạng HTML: giữ <sub>/<sup> (H2SO4, x²), <img> hình vẽ, bảng
    question: { type: String, required: true },
    // single_choice: trắc nghiệm A/B/C/D | short_answer: trả lời ngắn | true_false: đúng/sai nhiều ý
    type: {
        type: String,
        enum: ['single_choice', 'short_answer', 'true_false', 'essay'],
        default: 'single_choice'
    },
    options: { type: [String], default: [] },
    correct_index: { type: Number, default: 0 },
    // Nhiều đáp án đúng (vd "A và B") — dùng cho trắc nghiệm khách quan chọn nhiều
    correct_indexes: { type: [Number], default: [] },
    // Đáp án câu trả lời ngắn, nhiều cách viết đúng cách nhau bằng ";" hoặc "/"
    answer: { type: String, default: '' },
    statements: { type: [statementSchema], default: [] },
    explanation: { type: String, default: '' }
}, { _id: false });

const questionBankSchema = new mongoose.Schema({
    room_code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    questions: { type: [questionItemSchema], default: [] },
    // Số mã đề: 1 = một đề, >1 = xáo thành nhiều mã (101, 102, ...)
    code_count: { type: Number, default: 1 },
    shuffle_options: { type: Boolean, default: true },
    // Thời gian làm bài: start_at rỗng = mở ngay; duration_minutes = 0 = không giới hạn
    start_at: { type: String, default: '' },
    duration_minutes: { type: Number, default: 0 },
    updated_at: { type: String, required: true }
}, { timestamps: true });

module.exports = mongoose.model('QuestionBank', questionBankSchema);
module.exports.questionItemSchema = questionItemSchema;
module.exports.statementSchema = statementSchema;
