const mongoose = require('mongoose');

const roomSchema = new mongoose.Schema({
    room_code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    // Tên địa điểm / trường tổ chức thi (do quản trị viên nhập)
    venue_name: { type: String, default: '', trim: true },
    // Số phòng (1, 2, ...) để hiển thị "THPT Hải Lăng · Phòng 1"
    room_number: { type: Number, default: 0 },
    // Xóa phòng = active=false: từ chối đăng nhập ngay, giữ dữ liệu để đối soát
    active: { type: Boolean, default: true },
    frontend_port: { type: Number, default: 0 },
    backend_port: { type: Number, default: 0 },
    created_at: { type: String, required: true }
}, { timestamps: true });

module.exports = mongoose.model('Room', roomSchema);
