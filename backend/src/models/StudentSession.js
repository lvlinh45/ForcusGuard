const mongoose = require('mongoose');

const studentSessionSchema = new mongoose.Schema({
    room_code: { type: String, required: true, uppercase: true, trim: true },
    student_id: { type: String, required: true, uppercase: true, trim: true },
    student_name: { type: String, required: true, trim: true },
    student_class: { type: String, default: '', trim: true },
    student_school: { type: String, default: '', trim: true },
    login_time: { type: String, required: true },
    last_heartbeat_at: { type: Date, default: Date.now },
    ai_active: { type: Boolean, default: true },
    camera_active: { type: Boolean, default: true },
    frame_count: { type: Number, default: 0 },
    status: {
        type: String,
        enum: ['active', 'locked', 'heartbeat_lost', 'disconnected', 'submitted'],
        default: 'active'
    },
    violation_count: { type: Number, default: 0 },
    next_lock_threshold: { type: Number, default: 5 },
    is_locked: { type: Boolean, default: false },
    lock_reason: { type: String, default: '' },
    // Bài làm tạm (autosave) để máy chủ tự nộp khi hết giờ dù trình duyệt đã đóng
    draft_answers: { type: [new mongoose.Schema({
        source_index: { type: Number, default: -1 },
        type: { type: String, default: 'single_choice' },
        selected_answer: { type: String, default: '' },
        selected_answers: { type: [String], default: [] },
        answer_text: { type: String, default: '' },
        statement_answers: { type: [Boolean], default: [] }
    }, { _id: false })], default: [] },
    draft_exam_code: { type: String, default: '' },
    draft_saved_at: { type: String, default: '' },
    exam_result: {
        answered_count: { type: Number, default: 0 },
        total_questions: { type: Number, default: 0 },
        correct_count: { type: Number, default: 0 },
        score: { type: Number, default: 0 },
        submitted_at: { type: String, default: '' },
        // Mã đề thí sinh được phát (101, 102, ...) khi bật nhiều mã đề
        exam_code: { type: String, default: '' },
        // Lưu toàn bộ bài làm để xem lại / tải về DOCX
        answers: {
            type: [new mongoose.Schema({
                source_index: { type: Number, default: -1 },
                type: { type: String, default: 'single_choice' },
                selected: { type: String, default: '' },
                // Trắc nghiệm chọn nhiều đáp án
                selected_list: { type: [String], default: [] },
                text: { type: String, default: '' },
                statements: { type: [Boolean], default: [] },
                is_correct: { type: Boolean, default: false },
                // Câu tự luận: chờ giám thị chấm tay
                needs_manual_grading: { type: Boolean, default: false }
            }, { _id: false })],
            default: []
        }
    }
}, { timestamps: true });

studentSessionSchema.index({ room_code: 1, student_id: 1 }, { unique: true });

module.exports = mongoose.model('StudentSession', studentSessionSchema);
