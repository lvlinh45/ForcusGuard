const mongoose = require('mongoose');

/** Mã đề được gán cố định cho từng thí sinh — tải lại trang không đổi mã. */
const examAssignmentSchema = new mongoose.Schema({
    room_code: { type: String, required: true, uppercase: true, trim: true },
    student_id: { type: String, required: true, uppercase: true, trim: true },
    exam_code: { type: String, required: true, trim: true },
    assigned_at: { type: String, default: '' }
}, { timestamps: true });

examAssignmentSchema.index({ room_code: 1, student_id: 1 }, { unique: true });

module.exports = mongoose.model('ExamAssignment', examAssignmentSchema);
