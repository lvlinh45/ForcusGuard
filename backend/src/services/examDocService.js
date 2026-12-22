/**
 * Chuyển file đề thi (DOCX / PDF / TXT / XLSX) thành câu hỏi có thể làm trực tiếp.
 *
 * Nguyên tắc giữ nguyên nội dung:
 * - DOCX: đọc bằng mammoth -> HTML, giữ <sub>/<sup> (công thức hoá học như H2SO4), bảng, hình vẽ.
 * - Ảnh (đồ thị, hình học) được tách ra file thật rồi nhúng lại bằng <img src="/api/exam-media/...">,
 *   không nén lại, không đổi kích thước nên không bị mờ.
 * - PDF: trích text theo đúng thứ tự; ký tự Unicode (², ³, →, ⇌, ⁺, ⁻) giữ nguyên.
 */

const mammoth = require('mammoth');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const { extractDataUriImages } = require('../utils/examMediaStorage');
const { parseQuestionsFromExcelBuffer } = require('./excelService');

const { EXTRA_EXT, IMAGE_EXT, parseUniversal } = require('./universalFormats');
const SUPPORTED_EXT = ['docx', 'pdf', 'txt', 'md', 'xlsx', ...EXTRA_EXT];

const BLOCK_SPLIT = /<\/(?:p|div|li|h[1-6]|tr|table)>|<br\s*\/?>/i;

function decodeEntities(text) {
    return String(text || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

/** Bỏ thẻ HTML để lấy text thuần (dùng cho việc nhận dạng cấu trúc). */
function plainText(html) {
    return decodeEntities(
        String(html || '')
            .replace(/<img\b[^>]*>/gi, ' [hình] ')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/\s+/g, ' ')
        .trim();
}

/** Chỉ giữ thẻ an toàn cho phần hiển thị câu hỏi (chống XSS từ file admin tải lên). */
function sanitizeExamHtml(html) {
    return String(html || '')
        .replace(/<\s*(script|iframe|object|embed|link|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
        .replace(/<\s*(script|iframe|object|embed|link|style)[^>]*\/?>/gi, '')
        .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
        .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
        .replace(/javascript:/gi, '');
}

function htmlToBlocks(html) {
    return String(html || '')
        .replace(/\r/g, '')
        .split(BLOCK_SPLIT)
        .map((block) => block.trim())
        .filter((block) => block && plainText(block).length + (/<img/i.test(block) ? 3 : 0) > 0);
}

const Q_START = /^(?:câu(?:\s*hỏi)?|Câu(?:\s*Hỏi)?|CÂU(?:\s*HỎI)?|Cau|CAU|bài|Bài|BÀI)\s*([0-9]{1,3})\s*(?:\([^)]{1,25}\))?\s*[.):\-\u2013]\s*/;
const Q_START_NUM = /^([0-9]{1,3})\s*[.)]\s+\S/;
const OPTION_RE = /^([A-Da-d])\s*[.)\-:]\s*(.*)$/;
const ANSWER_RE = /^(?:đáp án|Đáp án|ĐÁP ÁN|đáp án đúng|Dap an|DAP AN|Answer|Trả lời|TRẢ LỜI)\s*[:：]?\s*(.*)$/i;
const TF_RE = /^([a-d])\s*[.)]\s*(.+?)[\s:–\-]*(đúng|sai|Đ|S)\s*[.)]?$/i;

/**
 * Bố cục "nội dung đề ... HẾT ... đáp án" (THPT, Tin học, HSG):
 * tách các block của phần đáp án để không bị đọc thành câu hỏi mới.
 */
function splitAnswerBlocks(blocks) {
    let sawEnd = -1;
    for (let i = 0; i < blocks.length; i++) {
        const text = plainText(blocks[i]).trim();
        // Chữ HẾT đứng riêng = kết thúc đề; phần sau (ma trận, đáp án, lời giải) không phải câu hỏi.
        // Đề nhiều mã có nhiều lần HẾT: cắt ở lần cuối để giữ đủ 22 câu của mỗi mã.
        if (/^[-–—\s]*HẾT\b/i.test(text)) { sawEnd = i; continue; }
        const isHeader = /^(?:BẢNG\s+)?ĐÁP\s*ÁN\s*$/i.test(text)
            || /^ĐÁP\s*ÁN\s*(?:VÀ|:|-)/i.test(text)
            || /^BẢNG\s+ĐÁP\s*ÁN\b/i.test(text)
            || /^HƯỚNG\s*DẪN\s*CHẤM\b/i.test(text)
            || /^THANG\s*ĐIỂM\b/i.test(text);
        // Không cắt nhầm "Đáp án: B" của một câu hỏi.
        if (isHeader && !/^ĐÁP\s*ÁN\s*[:：]?\s*[A-D0-9,.\s]{0,8}$/i.test(text)) {
            const cut = sawEnd >= 0 ? sawEnd : i;
            return {
                examBlocks: blocks.slice(0, cut),
                answerText: blocks.slice(cut).map((b) => plainText(b)).join('\n')
            };
        }
    }
    if (sawEnd >= 0) {
        return { examBlocks: blocks.slice(0, sawEnd), answerText: blocks.slice(sawEnd).map((b) => plainText(b)).join('\n') };
    }
    return { examBlocks: blocks, answerText: '' };
}

/** Đọc bảng/chuỗi đáp án cuối đề: "1. A", "1-A; 2-B", "Câu 1: B", "1. Đ S Đ S", "1. 5". */
function parseAnswerKey(text) {
    const key = { single: {}, tf: {}, short: {}, essay: {}, sections: {} };
    const src = String(text || '').replace(/\r/g, '').split(/LỜI GIẢI CHI TIẾT|HƯỚNG DẪN GIẢI/i)[0];
    const section = (roman) => {
        const r = String(roman || '').toUpperCase();
        if (!key.sections[r]) key.sections[r] = { single: {}, tf: {}, short: {}, essay: {} };
        return key.sections[r];
    };
    let part = '';
    const assign = (kind, n, value) => {
        key[kind][Number(n)] = value;
        if (part) section(part)[kind][Number(n)] = value;
    };

    const lines = src.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const sec = line.match(/^PHẦN\s*([IVX]+|\d+)/i);
        if (sec) part = String(sec[1]).toUpperCase().replace('1', 'I').replace('2', 'II').replace('3', 'III').replace('4', 'IV');

        // Bảng ngang: "Câu 1 2 3" rồi "Chọn C A C" (hoặc "ĐA | B | A")
        if (i + 1 < lines.length) {
            const nums = line.match(/^Câu\s*((?:\d{1,3}\s*[|;,\s]*){1,}\d{1,3})$/i);
            const vals = lines[i + 1].match(/^(?:ĐA|Đáp án|ĐÁP ÁN|Chọn|CHỌN)\s*[|:]?\s*(.+)$/i);
            if (nums && vals) {
                const ns = nums[1].match(/\d{1,3}/g) || [];
                const vs = vals[1].match(/[A-D]|-?\d+(?:[.,]\d+)?/gi) || [];
                ns.forEach((n, idx) => {
                    const value = vs[idx];
                    if (!value) return;
                    if (/^[A-D]$/i.test(value)) assign('single', n, value.toUpperCase());
                    else assign('short', n, value);
                });
                i++;
                continue;
            }
        }

        // Đúng/Sai dạng bảng dọc: "Câu 1 Câu 2..." rồi các dòng "a) Đ a) Đ ..."
        // (Có thể xuất hiện ở nhiều bảng cho các PHẦN khác nhau, nên KHÔNG chạm i).
        const tfCols = line.match(/^Câu\s*\d{1,3}(?:\s+Câu\s*\d{1,3})+$/i) && !/Câu\s*\d{1,3}\s*[.:]/.test(line);
        if (tfCols) {
            const nums = (line.match(/\d{1,3}/g) || []).map(Number);
            let j = i + 1;
            while (j < lines.length && /^[a-d]\)\s*(?:Đ|S|Đúng|Sai)/i.test(lines[j])) {
                const flags = [...lines[j].matchAll(/([a-d])\)\s*(Đ|S|Đúng|Sai)/gi)];
                flags.forEach((fm, idx) => {
                    const n = nums[idx];
                    if (!n) return;
                    const scope = part ? section(part) : key;
                    const currentFlags = scope.tf[n] || key.tf[n] || [false, false, false, false];
                    currentFlags[fm[1].toLowerCase().charCodeAt(0) - 97] = /^(đ|đúng)$/i.test(fm[2]);
                    assign('tf', n, currentFlags);
                });
                j++;
            }
        }

        // "1.A 2.B", "1 - A; 2 - B", "Câu 3: C"
        const singleRe = /(?:^|[\s;,])(?:Câu\s*)?(\d{1,3})\s*[.):\-]?\s*([A-D])(?=[\s,;.]|$)/g;
        let m;
        while ((m = singleRe.exec(line))) assign('single', m[1], m[2].toUpperCase());

        // Đúng/Sai: "1. Đ S Đ S", "Câu 2: Đúng, Sai, Đúng, Sai"
        const tfRe = /(?:^|[\s;,])(?:Câu\s*)?(\d{1,3})\s*[.):\-]?\s*((?:Đ|S|Đúng|Sai)(?:\s*[,;\/\-]?\s*(?:Đ|S|Đúng|Sai)){1,})/gi;
        while ((m = tfRe.exec(line))) {
            const flags = (m[2].match(/Đúng|Sai|Đ|S/gi) || []).map((t) => /^(đ|đúng)$/i.test(t));
            if (flags.length >= 2) assign('tf', m[1], flags.slice(0, 4));
        }

        // Trả lời ngắn: "3. 5", "Câu 2: 159,3 (vì ...)"
        const sm = line.match(/^(?:Câu\s*)?(\d{1,3})\s*[.):\-]\s*(-?\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?)\b(.*)$/i);
        if (sm) {
            const n = Number(sm[1]);
            const scope = part ? section(part) : key;
            if (scope.single[n] === undefined && scope.tf[n] === undefined) assign('short', n, sm[2].trim());
        }

        // Tự luận/HSG: "Bài 1: ..." hoặc "Câu 1: ..." trong phần hướng dẫn chấm.
        const em = line.match(/^(?:Bài|Câu)\s*(\d{1,3})\s*[:.\-]\s*(.+)$/i);
        if (em) {
            const n = Number(em[1]);
            const scope = part ? section(part) : key;
            scope.essay[n] = [scope.essay[n], em[2].trim()].filter(Boolean).join(' ');
        }
    }
    return key;
}

function hasAnswerKey(key) {
    return key && (Object.keys(key.single).length || Object.keys(key.tf).length || Object.keys(key.short).length || Object.keys(key.essay).length);
}

function isQuestionStart(text) {
    if (Q_START.test(text)) return true;
    // "1. ..." chỉ coi là câu mới khi đã có phương án của câu trước (hoặc chưa có câu nào)
    return Q_START_NUM.test(text);
}

/** Tách các phương án nằm trên cùng dòng: "Câu 1. ... A. ... B. ... C. ... D. ..." */
function splitInlineOptions(text) {
    const clean = String(text).replace(/^[\s─–—.\-]{0,6}/, '');
    const re = /(?:^|[\s.])([A-D])[.)\-:]\s*/g;
    const marks = [];
    let m;
    while ((m = re.exec(clean))) marks.push({ letter: m[1].toUpperCase(), start: m.index + m[0].length - 1, end: re.lastIndex });
    if (marks.length < 2) return null;
    return marks.map((mark, i) => ({
        letter: mark.letter,
        text: clean.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : undefined).trim()
    }));
}

/**
 * Tách danh sách câu hỏi từ HTML (đề DOCX) hoặc text (đề PDF/TXT).
 */
function parseQuestionsFromBlocks(blocks, roomCode, warnings = [], answerKey = null) {
    const questions = [];
    let current = null;
    let partType = null; // PHẦN I..IV của đề THPT
    let partRoman = '';
    const key = answerKey || { single: {}, tf: {}, short: {}, essay: {}, sections: {} };

    const flush = () => {
        if (!current) return;
        const q = current;
        current = null;

        const options = q.options.filter((o) => o.text.length > 0);
        let answerRaw = (q.answer || '').trim();
        const activeKey = (partRoman && key.sections?.[partRoman]) || key;
        // Khoá đáp án có thể trùng số giữa các PHẦN: ưu tiên đúng loại của phần hiện tại.
        if (!answerRaw && partType !== 'true_false' && partType !== 'essay') {
            answerRaw = partType === 'short_answer'
                ? (activeKey.short[q.number] || '')
                : (activeKey.single[q.number] || activeKey.short[q.number] || '');
        }

        if (partType === 'essay' || q.forceEssay) {
            questions.push({ number: q.number, question: sanitizeExamHtml(q.html), type: 'essay',
                options: [], correct_index: 0, answer: answerRaw || (activeKey.essay[q.number] || ''), statements: [] });
            return;
        }
        if (partType === 'short_answer' && (answerRaw || options.length < 2)) {
            questions.push({ number: q.number, question: sanitizeExamHtml(q.html), type: 'short_answer',
                options: [], correct_index: 0, answer: answerRaw, statements: [] });
            return;
        }

        // 1) Trắc nghiệm A/B/C/D
        if (options.length >= 2) {
            let correctIndex = -1;
            const letterMatch = answerRaw.match(/^([A-D])\b/i) || answerRaw.match(/\b([A-D])\s*(?:đúng|Đúng)?$/);
            if (letterMatch) {
                correctIndex = options.findIndex((o) => o.letter === letterMatch[1].toUpperCase());
            }
            if (correctIndex < 0 && answerRaw) {
                const norm = (s) => plainText(s).toLowerCase().replace(/\s+/g, '');
                correctIndex = options.findIndex((o) => norm(o.text) === norm(answerRaw));
            }
            if (correctIndex < 0) {
                warnings.push(`Câu ${q.number}: không xác định được đáp án đúng, tạm lấy phương án ${options[0].letter}.`);
                correctIndex = 0;
            }
            questions.push({
                number: q.number,
                question: sanitizeExamHtml(q.html),
                type: 'single_choice',
                options: options.map((o) => sanitizeExamHtml(o.text)),
                correct_index: correctIndex,
                answer: '',
                statements: []
            });
            return;
        }

        // 2) Đúng/Sai nhiều phát biểu (dạng a) ... Đúng, b) ... Sai)
        if (q.statements.length >= 2) {
            const tfKey = (activeKey.tf[q.number] || key.tf[q.number] || []);
            questions.push({
                number: q.number,
                question: sanitizeExamHtml(q.html),
                type: 'true_false',
                options: [],
                correct_index: 0,
                answer: '',
                statements: q.statements.map((s, i) => ({ text: sanitizeExamHtml(s.text), correct: tfKey[i] !== undefined ? Boolean(tfKey[i]) : s.correct }))
            });
            return;
        }

        // 3) Trả lời ngắn
        if (answerRaw || key.short[q.number]) {
            questions.push({
                number: q.number,
                question: sanitizeExamHtml(q.html),
                type: 'short_answer',
                options: [],
                correct_index: 0,
                answer: plainText(answerRaw || key.short[q.number]),
                statements: []
            });
            return;
        }

        // Giữ lại câu để giám thị bổ sung đáp án — không được sót câu nào.
        warnings.push(`Câu ${q.number}: chưa nhận diện được phương án/đáp án, đã giữ lại dạng tự luận để bạn kiểm tra.`);
        questions.push({
            number: q.number,
            question: sanitizeExamHtml(q.html),
            type: 'essay',
            options: [],
            correct_index: 0,
            answer: '',
            statements: []
        });
    };

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        const text = plainText(block);

        const sec = text.match(/^PHẦN\s*([IVX]+|\d+)\s*[.:\-]/i);
        if (sec) {
            flush();
            const roman = String(sec[1]).toUpperCase().replace('1', 'I').replace('2', 'II').replace('3', 'III').replace('4', 'IV');
            partRoman = roman;
            partType = roman === 'I' ? 'single_choice' : roman === 'II' ? 'true_false'
                : roman === 'III' ? 'short_answer' : 'essay';
            continue;
        }

        const qMatch = text.match(Q_START) || text.match(Q_START_NUM);
        const canStartNew = Q_START.test(text) || !current || current.options.length > 0 || current.statements.length > 0 || !!current.answer;
        if (qMatch && canStartNew) {
            flush();
            const number = Number(qMatch[1]);
            const bodyText = text.slice(qMatch[0].length).trim();
            const bodyHtml = sanitizeExamHtml(block)
                .replace(/^(?:\s|<[^>]*>)*(?:Câu|Câu hỏi|CÂU|câu|Bài|BÀI|bài)?\s*[0-9]{1,3}\s*[.):\-\u2013]\s*/i, '')
                .replace(/^(?:\s|<\/[^>]+>)+/, '');
            current = {
                number: Number.isFinite(number) ? number : questions.length + 1,
                html: bodyHtml || sanitizeExamHtml(block),
                options: [],
                statements: [],
                answer: '',
                // HSG/Tin tự luận thường bắt đầu bằng "Bài 1": không tách a) b) thành phương án.
                forceEssay: /^Bài\b/i.test(text)
            };
            // Dòng đầu có thể chứa luôn các phương án (A. ... B. ...) hoặc đáp án
            const inlineOpts = splitInlineOptions(bodyText) || splitInlineOptions(bodyText.toLowerCase().replace(/^./, bodyText[0] || ''));
            if (inlineOpts) {
                current.options = inlineOpts;
                current.html = sanitizeExamHtml(block).split(/([A-D])[.)\-:]\s+/)[0] || current.html;
            }
            const inlineAnswer = bodyText.match(ANSWER_RE);
            if (inlineAnswer) current.answer = inlineAnswer[1] || '';
            continue;
        }

        if (!current) continue;

        const answerMatch = text.match(ANSWER_RE);
        if (answerMatch) {
            current.answer = answerMatch[1] || current.answer;
            continue;
        }

        const inlineOpts = splitInlineOptions(text);
        if (inlineOpts) {
            // Nối phương án bị xuống dòng: "A." (dòng trước) + nội dung A + "B. ... C. ..."
            if (current.options.length > 0) {
                const firstMark = text.search(/(?:^|\s)[A-D][.)\-:]\s*/);
                const prefix = firstMark > 0 ? text.slice(0, firstMark).trim() : '';
                const last = current.options[current.options.length - 1];
                if (!last.text && prefix) last.text = prefix;
                for (const opt of inlineOpts) {
                    if (!current.options.some((o) => o.letter === opt.letter)) current.options.push(opt);
                }
            } else {
                current.options.push(...inlineOpts);
            }
            continue;
        }

        const optionMatch = partType === 'true_false' ? null : text.match(OPTION_RE);
        const looseOption = partType === 'true_false' ? null : text.match(/(?:^|\s)([A-D])[.)\-:]\s*(.*)$/);
        if (looseOption && (partType === 'single_choice' || current.options.length > 0) && current.statements.length === 0) {
            // PDF hay tách "B." ra dòng riêng: nối phần trước vào phương án trước, rồi mở phương án mới.
            const before = text.slice(0, looseOption.index).trim();
            if (before && current.options.length > 0) {
                current.options[current.options.length - 1].text += ` ${before}`;
            }
            current.options.push({ letter: looseOption[1].toUpperCase(), text: looseOption[2].trim() });
            continue;
        }
        if (optionMatch && current.statements.length === 0 && (!partType || partType === 'single_choice' || current.options.length > 0)) {
            current.options.push({ letter: optionMatch[1].toUpperCase(), text: optionMatch[2] });
            // Ảnh trong phương án phải đi kèm phương án đó
            const imgMatch = block.match(/<img\b[^>]*>/i);
            if (imgMatch && !optionMatch[2].includes('[hình]')) {
                current.options[current.options.length - 1].text += ` ${imgMatch[0]}`;
            }
            continue;
        }

        const tfSimple = partType === 'true_false' && current.options.length === 0
            ? text.match(/^([a-d])[.)\-:]\s*(.+)$/i) : null;
        if (tfSimple) {
            current.statements.push({ text: tfSimple[2].trim(), correct: /\b(đúng|true)\b/i.test(tfSimple[2]) });
            continue;
        }

        const tfMatch = text.match(TF_RE);
        if (tfMatch && current.options.length === 0) {
            const flag = tfMatch[3].toLowerCase();
            current.statements.push({
                text: tfMatch[2].trim(),
                correct: flag === 'đúng' || flag === 'đ' || flag === 'd'
            });
            continue;
        }

        // Dòng nối tiếp của câu hỏi (công thức, hình vẽ, ngữ cảnh)
        if (current.options.length === 0 && current.statements.length === 0) {
            current.html += `<br>${sanitizeExamHtml(block)}`;
        } else if (current.options.length > 0) {
            // PDF thường ghi "A." ở một dòng và công thức ở dòng ngay sau — nối vào đúng phương án.
            current.options[current.options.length - 1].text += ` ${sanitizeExamHtml(block)}`;
        } else if (current.statements.length > 0) {
            current.statements[current.statements.length - 1].text += ` ${plainText(block)}`;
        }
    }
    flush();

    return questions;
}

async function parseDocx(buffer, roomCode, warnings) {
    const result = await mammoth.convertToHtml({ buffer }, { styleMap: ['u => u'] });
    if (result.messages && result.messages.length) {
        warnings.push(`DOCX: ${result.messages.length} cảnh báo khi đọc định dạng.`);
    }
    const blocks = htmlToBlocks(result.value).map((block) => extractDataUriImages(block, roomCode).html);
    return { blocks, text: '' };
}

async function parsePdf(buffer, warnings) {
    const data = await pdfParse(buffer);
    const lines = String(data.text || '')
        .split(/\n{1,}/)
        .map((l) => l.replace(/\s+$/, '').trim())
        .filter(Boolean);
    if (data.numpages && lines.length < 3) {
        warnings.push('PDF có thể là bản scan (ảnh) — cần OCR trước khi nhập, hiện chỉ đọc được text.');
    }
    return {
        text: lines.join('\n'),
        blocks: lines.map((line) => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`)
    };
}

/**
 * @returns {Promise<{questions: Array, warnings: string[], format: string}>}
 */
/** Đếm số câu trong đề gốc để đối chiếu — không cho sót câu nào. */
function countSourceQuestions(text) {
    const t = String(text || '')
        .replace(/<img\b[^>]*>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/[ \t]+/g, ' ');
    const re = /(?:Câu|CÂU|câu|Cau|CAU)\s*(\d{1,3})\s*(?:\([^)]{1,15}\))?\s*[.):\-–]/g;
    let total = 0, m;
    while ((m = re.exec(t))) {
        // Bỏ các câu trong hướng dẫn "trả lời từ câu 1 đến câu 16" — không phải câu hỏi.
        const before = t.slice(Math.max(0, m.index - 8), m.index).toLowerCase();
        const after = t.slice(re.lastIndex, re.lastIndex + 10).toLowerCase();
        if (/từ\s*$/.test(before) || /đến\s*$/.test(before) || /^\s*đến/.test(after)) continue;
        total++;
    }
    if (total) return total;
    const numbered = t.split(/\n+/).map((l) => l.trim()).filter((l) => /^\d{1,3}\s*[.)]\s+\S/.test(l));
    return numbered.length || null;
}

async function parseExamFile({ buffer, filename, roomCode = 'ROOM' }) {
    const warnings = [];
    const ext = (String(filename || '').split('.').pop() || '').toLowerCase();

    if (!SUPPORTED_EXT.includes(ext)) {
        throw new Error(`Định dạng .${ext} chưa hỗ trợ. Chấp nhận: ${SUPPORTED_EXT.join(', ')}`);
    }

    const finish = (format, questions, sourceText) => {
        const expected = countSourceQuestions(sourceText);
        if (expected && questions.length && questions.length < expected) {
            warnings.push(`Đối chiếu: đề gốc có ${expected} câu nhưng chỉ đọc được ${questions.length} câu. Vui lòng kiểm tra lại tệp đề.`);
        }
        return { format, warnings, questions, source_count: expected, parsed_count: questions.length };
    };

    // 1) Định dạng bổ sung (CSV/JSON/XLS/HTML/ODT/PPTX/ảnh OCR)
    if (EXTRA_EXT.includes(ext)) {
        const u = await parseUniversal({ buffer, ext, roomCode, warnings });
        if (u.questions && u.questions.length) return finish(ext, u.questions, '');
        const questions = parseQuestionsFromBlocks(u.blocks || [], roomCode, warnings);
        return finish(ext, questions, (u.blocks || []).join(' '));
    }

    // 2) Excel chuẩn A..G (giữ nguyên luồng cũ)
    if (ext === 'xlsx') {
        const { parseExamExcel } = require('./examExcelService');
        const result = await parseExamExcel(buffer, roomCode);
        return finish(ext, result.questions || [], '');
    }

    // 3) DOCX — thử bộ đọc đề THPT 4 phần trước, sau đó đến bộ đọc thường
    if (ext === 'docx') {
        const parsed = await parseDocx(buffer, roomCode, warnings);
        let sourceText = parsed.blocks.join(' ');
        const structured = await require('./physicsDocxService').parseStructuredDocx(buffer, roomCode);
        if (structured.questions.length >= 4) {
            warnings.push(...structured.warnings);
            const rawHtml = (await mammoth.convertToHtml({ buffer }, { styleMap: ['u => u'] })).value || '';
            const cut = String(rawHtml).search(/ĐÁP ÁN\s+VÀ\s+HƯỚNG\s+DẪN\s+CHẤM/i);
            sourceText = cut >= 0 ? rawHtml.slice(0, cut) : rawHtml;
            return finish(ext, structured.questions, sourceText);
        }
        // Tệp không có câu hỏi nào (ví dụ ma trận/đặc tả): báo lỗi rõ ràng thay vì tạo câu rác.
        const split = splitAnswerBlocks(parsed.blocks);
        const flat = split.examBlocks.map(plainText).join(' ');
        const head = flat.slice(0, 900);
        // Ma trận/đặc tả có bảng "Bài 1", "Bài 2" trùng tên với câu HSG -> phải từ chối.
        if (/MA TRẬN|BẢNG ĐẶC TẢ/i.test(head) && !/ĐỀ (THI|KIỂM TRA)/i.test(head)) {
            throw new Error('Tệp không phải đề thi: đây là ma trận/đặc tả, không có câu hỏi để nhập.');
        }
        if (!/PHẦN\s*[IVX\d]+/i.test(flat) && !/(?:^|\s)(?:Câu|Bài)\s*\d{1,3}\s*[.):\-–]/i.test(flat)) {
            throw new Error('Tệp không phải đề thi: không tìm thấy câu hỏi nào (cần có "Câu 1.", "Bài 1.", "PHẦN I"...).');
        }
        const questions = parseQuestionsFromBlocks(split.examBlocks, roomCode, warnings, parseAnswerKey(split.answerText));
        return finish(ext, questions, flat);
    }

    // 4) PDF / TXT / MD
    const parsed = ext === 'pdf'
        ? await parsePdf(buffer, warnings)
        : {
            blocks: String(buffer.toString('utf8').replace(/^\uFEFF/, ''))
                .split(/\n{1,}/).map((l) => decodeEntities(l.trim())).filter(Boolean)
                .map((l) => `<p>${l}</p>`),
            text: ''
        };
    const split = splitAnswerBlocks(parsed.blocks);
    const answerKey = parseAnswerKey(split.answerText);
    const questions = parseQuestionsFromBlocks(split.examBlocks, roomCode, warnings, answerKey);
    return finish(ext, questions, split.examBlocks.join(' '));
}

module.exports = { parseExamFile, parseQuestionsFromBlocks, plainText, sanitizeExamHtml, SUPPORTED_EXT };
