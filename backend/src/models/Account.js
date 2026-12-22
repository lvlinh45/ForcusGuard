const mongoose = require('mongoose');

const accountSchema = new mongoose.Schema({
    room_code: { type: String, required: true, uppercase: true, trim: true },
    // role: 'student' | 'admin' (quản trị viên) | 'proctor' (giám thị)
    role: { type: String, enum: ['student', 'admin', 'proctor'], default: 'student' },
    // student_id dùng cho thí sinh; username dùng cho giám thị
    student_id: { type: String, default: '', uppercase: true, trim: true },
    username: { type: String, default: '', trim: true },
    password_hash: { type: String, required: true },
    student_name: { type: String, default: '', trim: true },
    student_class: { type: String, default: '', trim: true },
    student_school: { type: String, default: '', trim: true },
    created_at: { type: String, required: true }
}, { timestamps: true });

accountSchema.index({ room_code: 1, student_id: 1 }, { unique: true, partialFilterExpression: { role: 'student' } });
accountSchema.index({ room_code: 1, username: 1 }, { unique: true, partialFilterExpression: { role: { $in: ['admin', 'proctor'] } } });

module.exports = mongoose.model('Account', accountSchema);
