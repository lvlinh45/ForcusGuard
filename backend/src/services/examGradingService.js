/**
 * Chấm bài + tự nộp khi hết giờ ở phía máy chủ.
 *
 * Mục đích:
 * - Dùng CHUNG một đoạn chấm điểm cho API nộp bài và bộ tự nộp khi hết giờ,
 *   để điểm của bài tự nộp không lệch với bài nộp tay.
 * - Hết giờ phát đề + thời gian làm bài: mọi thí sinh còn phiên trong phòng
 *   được nộp bài ngay, kể cả khi trình duyệt của thí sinh đã đóng/ngủ.
 * - Bài làm dở được lưu tạm (autosave) để bộ tự nộp chấm đúng phần đã làm.
 */
const StudentSession = require('../models/StudentSession');
const QuestionBank = require('../models/QuestionBank');
const ExamVariant = require('../models/ExamVariant');
const ExamAssignment = require('../models/ExamAssignment');
const { getVietnamTimeString, vnStringToEpoch } = require('../utils/time');

function normalizeShort(text) {
    return String(text || '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/\\s+/g, ' ')
        .replace(/[.,;:!?'"`()]/g, '')
        .trim();
}

/** Chấm danh sách đáp án thí sinh gửi lên theo bộ câu hỏi của đúng mã đề. */
function gradeAnswerList(questions, answerList) {
    let answeredCount = 0;
    let correctCount = 0;
    const storedAnswers = [];

    for (const item of Array.isArray(answerList) ? answerList : []) {
        const q = questions[item.source_index];
        if (!q) continue;
        const type = q.type || 'single_choice';
        const record = {
            source_index: Number(item.source_index),
            type,
            selected: '',
            selected_list: [],
            text: '',
            statements: [],
            is_correct: false,
            needs_manual_grading: false
        };

        if (type === 'short_answer') {
            const given = String(item.answer_text ?? item.selected_answer ?? '').trim();
            record.text = given;
            if (given) {
                answeredCount++;
                const alternatives = String(q.answer || '')
                    .split(/[;\n]|\s\/\s/)
                    .map(normalizeShort)
                    .filter(Boolean);
                record.is_correct = alternatives.includes(normalizeShort(given));
                if (record.is_correct) correctCount++;
            }
        } else if (type === 'essay') {
            record.text = String(item.answer_text ?? '').trim();
            record.needs_manual_grading = true;
            if (record.text) answeredCount++;
        } else if (type === 'true_false') {
            const given = Array.isArray(item.statement_answers) ? item.statement_answers.map(Boolean) : [];
            record.statements = given;
            if (given.length) {
                answeredCount++;
                const expected = (q.statements || []).map((s) => Boolean(s.correct));
                record.is_correct = expected.length === given.length && expected.every((v, i) => v === given[i]);
                if (record.is_correct) correctCount++;
            }
        } else if ((q.correct_indexes || []).length > 1) {
            const selectedList = Array.isArray(item.selected_answers)
                ? item.selected_answers.map((s) => String(s).trim()).filter(Boolean)
                : [];
            record.selected_list = selectedList;
            if (selectedList.length) {
                answeredCount++;
                const expected = (q.correct_indexes || []).map((i) => q.options[i]);
                record.is_correct = expected.length === selectedList.length && expected.every((t) => selectedList.includes(t));
                if (record.is_correct) correctCount++;
            }
        } else {
            const selected = String(item.selected_answer || '').trim();
            record.selected = selected;
            if (selected) {
                answeredCount++;
                const expectedText = q.options[q.correct_index];
                record.is_correct = selected === expectedText;
                if (record.is_correct) correctCount++;
            }
        }

        storedAnswers.push(record);
    }

    return { answeredCount, correctCount, storedAnswers, totalQuestions: questions.length };
}

/** Lấy đúng bộ câu hỏi và mã đề của thí sinh (ưu tiên mã đề đã gán/lưu). */
async function resolvePaper(room, studentId, examCode = '') {
    const [bank, variants] = await Promise.all([
        QuestionBank.findOne({ room_code: room }).lean(),
        ExamVariant.find({ room_code: room }).lean()
    ]);
    let code = String(examCode || '').trim().toUpperCase();
    let variant = variants.find((v) => v.code === code) || null;
    if (!variant && variants.length) {
        const assignment = await ExamAssignment.findOne({ room_code: room, student_id: studentId }).lean();
        code = assignment?.exam_code || code || variants[0].code;
        variant = variants.find((v) => v.code === code) || variants[0];
        code = variant?.code || code;
    }
    return {
        bank,
        questions: variant ? (variant.questions || []) : (bank?.questions || []),
        examCode: variant ? code : code
    };
}

/**
 * Nộp bài cho một thí sinh. Dùng cho cả nộp tay và tự nộp.
 * Trả về exam_result đã lưu, hoặc null nếu phòng chưa có đề.
 */
async function finalizeStudent({ room, studentId, answers = [], examCode = '', student = {} }) {
    const sid = String(studentId || '').trim().toUpperCase();
    const existing = await StudentSession.findOne({ room_code: room, student_id: sid }).lean();
    // Đã nộp thật rồi thì trả lại kết quả cũ, không chấm lại (tránh ghi đè).
    if (existing?.status === 'submitted' && existing.exam_result?.submitted_at) {
        return existing.exam_result;
    }

    const paper = await resolvePaper(room, sid, examCode || existing?.draft_exam_code || existing?.exam_result?.exam_code || '');
    if (!paper.questions.length) return null;

    const graded = gradeAnswerList(paper.questions, answers);
    const score = graded.totalQuestions > 0
        ? Number(((graded.correctCount / graded.totalQuestions) * 10).toFixed(2))
        : 0;
    const submittedAt = getVietnamTimeString();

    const updated = await StudentSession.findOneAndUpdate(
        { room_code: room, student_id: sid },
        {
            $set: {
                status: 'submitted',
                is_locked: false,
                lock_reason: '',
                exam_result: {
                    answered_count: graded.answeredCount,
                    total_questions: graded.totalQuestions,
                    correct_count: graded.correctCount,
                    score,
                    submitted_at: submittedAt,
                    exam_code: paper.examCode,
                    answers: graded.storedAnswers
                },
                draft_answers: [],
                draft_exam_code: '',
                draft_saved_at: ''
            },
            $setOnInsert: {
                student_name: student.student_name || existing?.student_name || sid,
                student_class: student.student_class || existing?.student_class || '',
                student_school: student.student_school || existing?.student_school || '',
                login_time: submittedAt
            }
        },
        { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return updated?.exam_result || null;
}

/**
 * Tự nộp toàn bộ thí sinh còn phiên khi phòng đã hết giờ làm bài.
 * Trả về số bài đã nộp để test/giám thị đối chiếu.
 */
async function finalizeExpiredRoom(roomCode, io = null) {
    const room = String(roomCode || '').trim().toUpperCase();
    const bank = await QuestionBank.findOne({ room_code: room }).lean();
    const startMs = bank?.start_at ? vnStringToEpoch(bank.start_at) : null;
    const duration = Number(bank?.duration_minutes || 0);
    if (!startMs || duration <= 0) return { room, submitted: 0 };
    const endMs = startMs + duration * 60_000;
    if (Date.now() < endMs) return { room, submitted: 0 };

    const sessions = await StudentSession.find({
        room_code: room,
        $or: [{ status: { $ne: 'submitted' } }, { 'exam_result.submitted_at': { $in: ['', null] } }]
    }).lean();

    let submitted = 0;
    for (const session of sessions) {
        try {
            const result = await finalizeStudent({
                room,
                studentId: session.student_id,
                answers: session.draft_answers || [],
                examCode: session.draft_exam_code || '',
                student: session
            });
            if (!result) continue;
            submitted++;
            if (io) {
                io.to(`student:${room}:${session.student_id}`).emit('exam_forced_submit', {
                    message: 'Đã hết thời gian làm bài. Hệ thống đã tự động nộp bài của bạn.',
                    result
                });
            }
        } catch (err) {
            console.error(`❌ Tự nộp ${room}/${session.student_id}:`, err.message);
        }
    }
    if (submitted && io) {
        io.to(`room:${room}:admins`).emit('update_students_list');
    }
    return { room, submitted };
}

/** Quét mỗi 5 giây; interval unref để không giữ tiến trình sống khi test. */
function startDeadlineWatcher(io, { intervalMs = 5000 } = {}) {
    const timer = setInterval(async () => {
        try {
            const banks = await QuestionBank.find({
                start_at: { $ne: '' },
                duration_minutes: { $gt: 0 }
            }).select('room_code start_at duration_minutes').lean();
            for (const bank of banks) {
                const endMs = (vnStringToEpoch(bank.start_at) || 0) + Number(bank.duration_minutes) * 60_000;
                if (endMs && Date.now() >= endMs) await finalizeExpiredRoom(bank.room_code, io);
            }
        } catch (err) {
            console.error('❌ Bộ tự nộp khi hết giờ:', err.message);
        }
    }, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    return timer;
}

module.exports = {
    normalizeShort,
    gradeAnswerList,
    resolvePaper,
    finalizeStudent,
    finalizeExpiredRoom,
    startDeadlineWatcher
};
