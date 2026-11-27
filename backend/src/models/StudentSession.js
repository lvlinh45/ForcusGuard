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
        enum: ['active', 'locked', 'heartbeat_lost', 'submitted'],
        default: 'active'
    },
    violation_count: { type: Number, default: 0 },
    next_lock_threshold: { type: Number, default: 5 },
    is_locked: { type: Boolean, default: false },
    lock_reason: { type: String, default: '' },
    exam_result: {
        answered_count: { type: Number, default: 0 },
        total_questions: { type: Number, default: 0 },
        correct_count: { type: Number, default: 0 },
        score: { type: Number, default: 0 },
        submitted_at: { type: String, default: '' }
    }
}, { timestamps: true });

studentSessionSchema.index({ room_code: 1, student_id: 1 }, { unique: true });

module.exports = mongoose.model('StudentSession', studentSessionSchema);
