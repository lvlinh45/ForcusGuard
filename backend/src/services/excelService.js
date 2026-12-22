const ExcelJS = require('exceljs');
const fs = require('fs');
const { getSnapshotFilePath } = require('../utils/snapshotStorage');

/**
 * Generates an in-memory .xlsx report workbook for a given room's violations and student sessions.
 */
async function buildRoomReportWorkbook(roomCode, logs, students) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FocusGuard Proctoring System';
    workbook.created = new Date();

    const logsSheet = workbook.addWorksheet('Nhật ký vi phạm');
    logsSheet.columns = [
        { header: 'STT', key: 'stt', width: 8 },
        { header: 'Phòng thi', key: 'room_code', width: 14 },
        { header: 'Thời gian (VN)', key: 'timestamp', width: 22 },
        { header: 'Mã SBD', key: 'student_id', width: 14 },
        { header: 'Họ và Tên', key: 'student_name', width: 28 },
        { header: 'Loại Vi Phạm', key: 'violation_type', width: 26 },
        { header: 'Chi Tiết', key: 'details', width: 45 },
        { header: 'Ảnh Bằng Chứng', key: 'snapshot_status', width: 28 }
    ];

    logsSheet.getRow(1).font = { bold: true };
    // Ảnh được nhúng trực tiếp vào workbook (không chỉ ghi đường dẫn).
    // getSnapshotFilePath giới hạn tên file trong thư mục snapshot đã cấu hình.
    for (let idx = 0; idx < logs.length; idx += 1) {
        const log = logs[idx];
        const row = logsSheet.addRow({
            stt: idx + 1,
            room_code: log.room_code || roomCode,
            timestamp: log.timestamp,
            student_id: log.student_id,
            student_name: log.student_name,
            violation_type: log.violation_type,
            details: log.details,
            snapshot_status: log.snapshot_filename
                ? `Đã nhúng ảnh: ${log.snapshot_filename}`
                : 'Không có ảnh'
        });

        row.height = 76;
        if (!log.snapshot_filename) continue;

        try {
            const imagePath = getSnapshotFilePath(log.snapshot_filename);
            if (!imagePath || !fs.existsSync(imagePath)) {
                row.getCell('snapshot_status').value = `Không tìm thấy ảnh: ${log.snapshot_filename}`;
                continue;
            }

            const imageBuffer = fs.readFileSync(imagePath);
            // File hiện được lưu đuôi .jpg; nhận diện nội dung thực tế để
            // hỗ trợ cả JPEG lẫn PNG mà không làm thay đổi cơ chế lưu ảnh.
            let extension = 'jpeg';
            if (imageBuffer.length >= 8 &&
                imageBuffer[0] === 0x89 && imageBuffer[1] === 0x50 &&
                imageBuffer[2] === 0x4E && imageBuffer[3] === 0x47) {
                extension = 'png';
            } else if (!(imageBuffer[0] === 0xFF && imageBuffer[1] === 0xD8)) {
                row.getCell('snapshot_status').value = 'Ảnh không đúng định dạng JPEG/PNG';
                continue;
            }

            const imageId = workbook.addImage({ buffer: imageBuffer, extension });
            // Cột H là cột ảnh bằng chứng; ExcelJS dùng chỉ số hàng/cột từ 0.
            logsSheet.addImage(imageId, {
                tl: { col: 7, row: row.number - 1 },
                br: { col: 8, row: row.number },
                editAs: 'oneCell'
            });
            row.getCell('snapshot_status').value = 'Đã đính kèm ảnh trong Excel';
        } catch (imageError) {
            row.getCell('snapshot_status').value = `Lỗi đọc ảnh: ${imageError.message}`;
        }
    }

    const studentsSheet = workbook.addWorksheet('Danh sách thí sinh');
    studentsSheet.columns = [
        { header: 'STT', key: 'stt', width: 8 },
        { header: 'Phòng thi', key: 'room_code', width: 14 },
        { header: 'Mã SBD', key: 'student_id', width: 14 },
        { header: 'Họ và Tên', key: 'student_name', width: 26 },
        { header: 'Lớp', key: 'student_class', width: 12 },
        { header: 'Trường', key: 'student_school', width: 22 },
        { header: 'Giờ vào thi (VN)', key: 'login_time', width: 22 },
        { header: 'Số vi phạm', key: 'violation_count', width: 14 },
        { header: 'Trạng thái', key: 'status', width: 18 },
        { header: 'Điểm bài làm', key: 'score', width: 14 }
    ];

    studentsSheet.getRow(1).font = { bold: true };
    students.forEach((s, idx) => {
        const statusMap = {
            active: 'Đang làm bài',
            locked: 'Đang bị khóa',
            heartbeat_lost: 'Mất tín hiệu AI',
            submitted: 'Đã nộp bài'
        };
        studentsSheet.addRow({
            stt: idx + 1,
            room_code: s.room_code || roomCode,
            student_id: s.student_id,
            student_name: s.student_name,
            student_class: s.student_class || '',
            student_school: s.student_school || '',
            login_time: s.login_time,
            violation_count: s.violation_count || 0,
            status: statusMap[s.status] || s.status,
            score: s.exam_result?.submitted_at ? `${s.exam_result.correct_count}/${s.exam_result.total_questions}` : 'Chưa nộp'
        });
    });

    return workbook.xlsx.writeBuffer();
}

/**
 * Builds a downloadable .xlsx template for importing exam questions.
 */
async function buildQuestionTemplateWorkbook() {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('BoDeMau');
    sheet.columns = [
        { header: 'STT', key: 'stt', width: 8 },
        { header: 'Câu hỏi', key: 'question', width: 48 },
        { header: 'Đáp án A', key: 'optA', width: 22 },
        { header: 'Đáp án B', key: 'optB', width: 22 },
        { header: 'Đáp án C', key: 'optC', width: 22 },
        { header: 'Đáp án D', key: 'optD', width: 22 },
        { header: 'Đáp án đúng (A/B/C/D)', key: 'correct', width: 22 }
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.addRow({
        stt: 1,
        question: 'Trong JavaScript, từ khóa nào dùng để khai báo hằng số?',
        optA: 'var',
        optB: 'let',
        optC: 'const',
        optD: 'function',
        correct: 'C'
    });
    sheet.addRow({
        stt: 2,
        question: 'Giao thức nào truyền tải dữ liệu web được mã hóa SSL/TLS?',
        optA: 'HTTP',
        optB: 'HTTPS',
        optC: 'FTP',
        optD: 'SMTP',
        correct: 'B'
    });
    return workbook.xlsx.writeBuffer();
}

/**
 * Parses an uploaded .xlsx buffer into validated question objects.
 */
async function parseQuestionsFromExcelBuffer(buffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) {
        throw new Error('File Excel không có sheet nào!');
    }

    const letterToIndex = { A: 0, B: 1, C: 2, D: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
    const questions = [];
    const warnings = [];

    sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // Skip header

        const cellText = (colIdx) => {
            const val = row.getCell(colIdx).text ?? row.getCell(colIdx).value ?? '';
            return String(val).trim();
        };

        // Support either 6 columns (Question, A, B, C, D, Correct) or 7 columns (STT, Question, A, B, C, D, Correct)
        const firstCol = cellText(1);
        const hasSttCol = /^\d+$/.test(firstCol) && Boolean(cellText(7));
        const offset = hasSttCol ? 1 : 0;

        const question = cellText(1 + offset);
        const options = [
            cellText(2 + offset),
            cellText(3 + offset),
            cellText(4 + offset),
            cellText(5 + offset)
        ].filter(Boolean);
        const correctRaw = cellText(6 + offset).toUpperCase();

        if (!question && options.length === 0) return;

        if (!question || options.length < 2) {
            warnings.push(`Dòng ${rowNumber}: Thiếu nội dung câu hỏi hoặc cần ít nhất 2 đáp án.`);
            return;
        }

        const correctIndex = letterToIndex[correctRaw] ?? 0;
        if (letterToIndex[correctRaw] === undefined || correctIndex >= options.length) {
            warnings.push(`Dòng ${rowNumber}: Đáp án đúng "${correctRaw}" không hợp lệ, mặc định chọn A.`);
        }

        questions.push({
            question,
            options,
            correct_index: correctIndex < options.length ? correctIndex : 0
        });
    });

    return { questions, warnings };
}

module.exports = {
    buildRoomReportWorkbook,
    buildQuestionTemplateWorkbook,
    parseQuestionsFromExcelBuffer
};
