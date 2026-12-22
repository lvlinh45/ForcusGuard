/**
 * Đọc file Excel theo bố cục:
 *   A: Câu hỏi | B: Loại | C..F: A/B/C/D (hoặc các ý đúng-sai) | G: Đáp án đúng
 *
 * Hỗ trợ:
 * - 4 loại: Trắc nghiệm khách quan, Trắc nghiệm đúng sai, Trắc nghiệm trả lời ngắn, Tự luận
 * - Nhiều đáp án đúng ("A và B", "A,B", "AB")
 * - Ảnh/đồ thị dán trong Excel: đọc từ xl/media + drawing anchor để gắn đúng câu hỏi (hoặc đúng phương án)
 */
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { saveExamMedia } = require('../utils/examMediaStorage');

const LETTERS = ['A', 'B', 'C', 'D'];

function detectType(raw) {
    const text = String(raw || '').toLowerCase().trim();
    if (!text) return 'single_choice';
    if (/trả lời ngắn|tl\s*ngắn/.test(text)) return 'short_answer';
    if (/đúng\s*sai|đúng\/sai|tn\s*đs/.test(text)) return 'true_false';
    // "TL" trong file gốc của FocusGuard = Tự luận
    if (/tự luận|^tl$/.test(text)) return 'essay';
    if (/khách quan|tn\s*kq/.test(text)) return 'single_choice';
    return 'single_choice';
}

/** "A và B" / "A,B" / "AB" / "1 A" -> [0,1] */
function parseLetterAnswers(raw, optionCount) {
    const text = String(raw || '').toUpperCase();
    const found = [];
    for (const letter of LETTERS) {
        if (new RegExp(`(^|[^A-Z])${letter}([^A-Z]|$)`).test(text)) found.push(LETTERS.indexOf(letter));
    }
    return found.filter((i) => i < optionCount);
}

/** "Đ,S,Đ" / "a-Đ b-S" / "Đúng Sai" / "A B" (ý A,B đúng) -> [true,false,true] */
function parseTrueFalseAnswers(raw, count) {
    const text = String(raw || '');
    const tokens = text.match(/đúng|sai|đ|s/gi) || [];
    if (tokens.length >= count) {
        return tokens.slice(0, count).map((t) => /^(đ|đúng)$/i.test(t));
    }
    // Dạng "A B": những ý được liệt kê là Đúng, còn lại Sai
    const upper = text.toUpperCase();
    const correctIdx = [];
    for (let i = 0; i < count; i++) {
        if (new RegExp(`(^|[^A-Z])${LETTERS[i]}([^A-Z]|$)`).test(upper)) correctIdx.push(i);
    }
    if (correctIdx.length > 0) {
        return Array.from({ length: count }, (_, i) => correctIdx.includes(i));
    }
    return tokens.map((t) => /^(đ|đúng)$/i.test(t)).slice(0, count);
}

function cellText(row, colIdx) {
    const cell = row.getCell(colIdx);
    const value = cell.text ?? cell.value ?? '';
    return String(value).trim();
}

/** Đọc drawing anchor: trả về [{row, col, mediaFile}] */
async function readImageAnchors(zip) {
    const anchors = [];
    const drawingFiles = Object.keys(zip.files).filter((n) => /^xl\/drawings\/drawing\d+\.xml$/.test(n));
    for (const drawingPath of drawingFiles) {
        const relsPath = drawingPath.replace('drawings/', 'drawings/_rels/') + '.rels';
        const relsFile = zip.file(relsPath);
        if (!relsFile) continue;
        const relsXml = await relsFile.async('string');
        const relMap = {};
        const normalizeTarget = (target) => {
            let s = String(target).replace(/^\/+/, '');
            if (s.startsWith('xl/')) return s;
            // Target tương đối so với xl/drawings/ (vd "../media/image1.png")
            const parts = (`xl/drawings/${s}`).split('/');
            const out = [];
            for (const part of parts) {
                if (part === '..') out.pop();
                else if (part && part !== '.') out.push(part);
            }
            return out.join('/');
        };
        for (const m of relsXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
            relMap[m[1]] = normalizeTarget(m[2]);
        }
        const xml = await zip.file(drawingPath).async('string');
        for (const anchor of xml.matchAll(/<xdr:(?:two|one)CellAnchor[\s\S]*?<\/xdr:(?:two|one)CellAnchor>/g)) {
            const block = anchor[0];
            const from = block.match(/<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/);
            const embed = block.match(/<a:blip[^>]*r:embed="([^"]+)"/);
            if (!from || !embed) continue;
            const target = relMap[embed[1]];
            if (!target) continue;
            anchors.push({ col: Number(from[1]), row: Number(from[2]), mediaFile: target });
        }
    }
    return anchors;
}

/**
 * @returns {Promise<{questions: Array, warnings: string[]}>}
 */
async function parseExamExcel(buffer, roomCode = 'ROOM') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error('File Excel không có sheet nào!');

    const warnings = [];
    const questions = [];
    const rowToQuestion = new Map();

    sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // header
        const questionText = cellText(row, 1);
        const typeRaw = cellText(row, 2);
        const options = [3, 4, 5, 6].map((c) => cellText(row, c)).filter((t) => t.length > 0);
        const answerRaw = cellText(row, 7);
        if (!questionText && options.length === 0) return;

        const type = detectType(typeRaw);
        const base = { number: questions.length + 1, question: questionText, type, options: [], correct_index: 0, correct_indexes: [], answer: '', statements: [] };

        if (type === 'single_choice') {
            if (options.length < 2) {
                warnings.push(`Dòng ${rowNumber}: cần ít nhất 2 phương án A/B/C/D.`);
                return;
            }
            const idx = parseLetterAnswers(answerRaw, options.length);
            if (idx.length === 0) {
                warnings.push(`Dòng ${rowNumber}: đáp án "${answerRaw}" không hợp lệ, mặc định A.`);
                base.correct_indexes = [0];
            } else {
                base.correct_indexes = idx;
            }
            base.correct_index = base.correct_indexes[0];
            base.options = options;
        } else if (type === 'true_false') {
            if (options.length < 2) {
                warnings.push(`Dòng ${rowNumber}: câu đúng/sai cần ít nhất 2 ý ở cột C..F.`);
                return;
            }
            const flags = parseTrueFalseAnswers(answerRaw, options.length);
            if (flags.length !== options.length) {
                warnings.push(`Dòng ${rowNumber}: đáp án đúng/sai "${answerRaw}" không khớp ${options.length} ý.`);
            }
            base.statements = options.map((text, i) => ({ text, correct: Boolean(flags[i]) }));
        } else if (type === 'essay') {
            base.answer = answerRaw;
        } else {
            base.answer = answerRaw;
        }

        rowToQuestion.set(rowNumber, questions.length);
        questions.push(base);
    });

    // Ảnh dán trong Excel
    try {
        const zip = await JSZip.loadAsync(buffer);
        const anchors = await readImageAnchors(zip);
        for (const anchor of anchors) {
            const qIndex = rowToQuestion.get(anchor.row + 1);
            if (qIndex === undefined) continue;
            const entry = zip.file(anchor.mediaFile);
            if (!entry) continue;
            const data = await entry.async('nodebuffer');
            const ext = (anchor.mediaFile.split('.').pop() || 'png').toLowerCase();
            const media = saveExamMedia(data, ext, roomCode);
            if (!media) continue;
            const imgTag = `<img src="${media.url}" alt="hình trong đề" />`;
            const q = questions[qIndex];
            if (anchor.col >= 2 && anchor.col <= 5) {
                const optIdx = anchor.col - 2;
                if (q.options[optIdx] !== undefined) q.options[optIdx] = `${q.options[optIdx]} ${imgTag}`;
                else q.question += imgTag;
            } else {
                q.question += imgTag;
            }
        }
        if (anchors.length > 0) warnings.push(`Đã tách ${anchors.length} hình ảnh từ Excel vào đề.`);
    } catch (err) {
        warnings.push(`Không đọc được ảnh trong Excel: ${err.message}`);
    }

    return { questions, warnings };
}

module.exports = { parseExamExcel, detectType, parseLetterAnswers, parseTrueFalseAnswers };