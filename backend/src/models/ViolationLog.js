const mongoose = require('mongoose');

const violationLogSchema = new mongoose.Schema({
    room_code: { type: String, required: true, uppercase: true, trim: true },
    student_id: { type: String, required: true, uppercase: true, trim: true },
    student_name: { type: String, required: true, trim: true },
    violation_type: { type: String, required: true, trim: true },
    details: { type: String, default: '' },
    snapshot_filename: { type: String, default: '' },
    snapshot_url: { type: String, default: '' },
    metrics: {
        head_x: { type: Number, default: null },
        head_y: { type: Number, default: null },
        ear: { type: Number, default: null },
        mar: { type: Number, default: null },
        face_count: { type: Number, default: null }
    },
    timestamp: { type: String, required: true }
}, { timestamps: true });

violationLogSchema.index({ room_code: 1, createdAt: -1 });
violationLogSchema.index({ room_code: 1, student_id: 1, createdAt: -1 });

module.exports = mongoose.model('ViolationLog', violationLogSchema);
