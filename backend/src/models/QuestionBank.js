const mongoose = require('mongoose');

const questionItemSchema = new mongoose.Schema({
    question: { type: String, required: true },
    options: [{ type: String, required: true }],
    correct_index: { type: Number, required: true }
}, { _id: false });

const questionBankSchema = new mongoose.Schema({
    room_code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    questions: { type: [questionItemSchema], default: [] },
    updated_at: { type: String, required: true }
}, { timestamps: true });

module.exports = mongoose.model('QuestionBank', questionBankSchema);
