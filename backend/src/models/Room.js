const mongoose = require('mongoose');

const roomSchema = new mongoose.Schema({
    room_code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    created_at: { type: String, required: true }
}, { timestamps: true });

module.exports = mongoose.model('Room', roomSchema);
