/**
 * Xuất đề thi / bài làm ra DOCX.
 * Hình vẽ được nhúng nguyên bản (đúng kích thước pixel, không nén lại),
 * công thức hoá học và số mũ giữ đúng dạng subscript/superscript của Word.
 */
const fs = require('fs');
const {
    Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType, HeadingLevel,
    Table, TableRow, TableCell
} = require('docx');
const { getExamMediaFilePath } = require('../utils/examMediaStorage');
const { getVietnamTimeString } = require('../utils/time');

function decodeEntities(text) {
    return String(text || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

/** Đọc kích thước ảnh PNG/JPEG để nhúng vào Word không bị bóp méo. */
function imageSize(buffer, ext) {
    try {
        if (ext === 'png' && buffer.length > 24) {
            return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
        }
        if ((ext === 'jpg' || ext === 'jpeg') && buffer.length > 4) {
            let offset = 2;
            while (offset < buffer.length - 9) {
                if (buffer[offset] !== 0xff) { offset += 1; continue; }
                const marker = buffer[offset + 1];
                const length = buffer.readUInt16BE(offset + 2);
                if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                    return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
                }
                offset += 2 + length;
            }
        }
    } catch {
        // ignore
    }
    return { width: 420, height: 315 };
}

function loadImage(src) {
    const match = String(src || '').match(/\/api\/exam-media\/([a-zA-Z0-9_.-]+)/);
    if (!match) return null;
    const filePath = getExamMediaFilePath(match[1]);
    if (!filePath) return null;
    try {
        const data = fs.readFileSync(filePath);
        const ext = (match[1].split('.').pop() || 'png').toLowerCase();
        const { width, height } = imageSize(data, ext);
        const maxWidth = 460;
        const scale = width > maxWidth ? maxWidth / width : 1;
        return new ImageRun({
            data,
            type: ext === 'jpg' ? 'jpg' : ext,
            transformation: { width: Math.round(width * scale), height: Math.round(height * scale) }
        });
    } catch {
        return null;
    }
}

/** HTML của câu hỏi -> mảng TextRun/ImageRun, giữ bold/italic/sub/sup và hình. */
function htmlToRuns(html, { size = 22, color } = {}) {
    const parts = [];
    let bold = false, italics = false, underline = false, sub = false, sup = false;
    const tokens = String(html || '').match(/<[^>]+>|[^<]+/g) || [];
    for (const token of tokens) {
        if (token.startsWith('<')) {
            const tag = token.toLowerCase();
            if (/^<b\b|^<strong/.test(tag)) bold = true;
            else if (/^<\/b|^<\/strong/.test(tag)) bold = false;
            else if (/^<i\b|^<em/.test(tag)) italics = true;
            else if (/^<\/i|^<\/em/.test(tag)) italics = false;
            else if (/^<u\b/.test(tag)) underline = true;
            else if (/^<\/u/.test(tag)) underline = false;
            else if (/^<sub\b/.test(tag)) sub = true;
            else if (/^<\/sub/.test(tag)) sub = false;
            else if (/^<sup\b/.test(tag)) sup = true;
            else if (/^<\/sup/.test(tag)) sup = false;
            else if (/^<img/.test(tag)) {
                const src = (token.match(/src\s*=\s*"([^"]+)"/i) || [])[1];
                const image = loadImage(src);
                if (image) parts.push(image);
            }
            continue;
        }
        const text = decodeEntities(token);
        if (!text) continue;
        parts.push(new TextRun({
            text,
            bold,
            italics,
            underline: underline ? { type: 'single' } : undefined,
            subScript: sub,
            superScript: sup,
            size,
            color
        }));
    }
    return parts;
}

function parseAnswerAlternatives(answer) {
    return String(answer || '')
        .split(/[;\n]|\s\/\s/)
        .map((s) => s.trim())
        .filter(Boolean);
}

/**
 * @param {object} params
 * @param {object} params.bank        QuestionBank document (lean)
 * @param {object} [params.session]   StudentSession (khi xuất bài làm)
 * @param {string[]} [params.order]   thứ tự source_index theo mã đề của thí sinh
 * @param {boolean} params.showKey    in đáp án đúng
 */
async function buildExamDocx({ bank, session, order, showKey = false, title }) {
    const questions = bank && Array.isArray(bank.questions) ? bank.questions : [];
    const indexed = order && order.length
        ? order.map((idx) => ({ q: questions[idx], sourceIndex: idx })).filter((x) => x.q)
        : questions.map((q, idx) => ({ q, sourceIndex: idx }));

    const children = [
        new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: title || 'ĐỀ THI FOCUSGUARD', bold: true, size: 32 })]
        }),
        new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({
                text: `Phòng: ${bank.room_code}  |  ${session ? `Thí sinh: ${session.student_name} (${session.student_id})` : 'Đề gốc'}  |  Mã đề: ${session?.exam_result?.exam_code || '—'}`,
                size: 20
            })]
        }),
        new Paragraph({ text: '' })
    ];

    indexed.forEach(({ q }, displayIndex) => {
        children.push(new Paragraph({
            spacing: { before: 160 },
            children: [
                new TextRun({ text: `Câu ${displayIndex + 1}. `, bold: true, size: 24 }),
                ...htmlToRuns(q.question, { size: 24 })
            ]
        }));

        if (q.type === 'short_answer') {
            children.push(new Paragraph({
                children: [new TextRun({ text: 'Trả lời: ................................', size: 22 })]
            }));
        }

        if (q.type === 'true_false') {
            (q.statements || []).forEach((statement, sIdx) => {
                children.push(new Paragraph({
                    indent: { left: 240 },
                    children: [
                        new TextRun({ text: `${String.fromCharCode(97 + sIdx)}) `, size: 22 }),
                        ...htmlToRuns(statement.text, { size: 22 }),
                        new TextRun({ text: showKey ? `   [${statement.correct ? 'ĐÚNG' : 'SAI'}]` : '   [ ] Đúng   [ ] Sai', bold: showKey, size: 20 })
                    ]
                }));
            });
        }

        (q.options || []).forEach((option, oIdx) => {
            const isCorrect = showKey && Number(q.correct_index) === oIdx;
            children.push(new Paragraph({
                indent: { left: 240 },
                children: [
                    new TextRun({ text: `${String.fromCharCode(65 + oIdx)}. `, bold: isCorrect, color: isCorrect ? 'C00000' : undefined, size: 22 }),
                    ...htmlToRuns(option, { size: 22, color: isCorrect ? 'C00000' : undefined })
                ]
            }));
        });

        if (showKey) {
            if (q.type === 'short_answer') {
                children.push(new Paragraph({
                    children: [new TextRun({ text: `Đáp án: ${parseAnswerAlternatives(q.answer).join(' / ')}`, bold: true, color: 'C00000', size: 20 })]
                }));
            } else if (q.type === 'single_choice') {
                children.push(new Paragraph({
                    children: [new TextRun({ text: `Đáp án: ${String.fromCharCode(65 + Number(q.correct_index || 0))}`, bold: true, color: 'C00000', size: 20 })]
                }));
            }
        }
    });

    if (session) {
        const answers = (session.exam_result && session.exam_result.answers) || [];
        children.push(new Paragraph({ text: '', pageBreakBefore: true }));
        children.push(new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun({ text: 'BÀI LÀM CỦA THÍ SINH', bold: true, size: 28 })]
        }));
        children.push(new Paragraph({
            children: [new TextRun({
                text: `Điểm: ${session.exam_result?.score ?? 0}/10   |   Đúng ${session.exam_result?.correct_count ?? 0}/${session.exam_result?.total_questions ?? questions.length}   |   Nộp lúc: ${session.exam_result?.submitted_at || ''}`,
                size: 22
            })]
        }));

        indexed.forEach(({ q }, displayIndex) => {
            const answer = answers.find((a) => Number(a.source_index) === (order && order.length ? order[displayIndex] : displayIndex));
            const line = [];
            if (!answer) {
                line.push(new TextRun({ text: 'Chưa trả lời', italics: true, size: 20 }));
            } else if (q.type === 'short_answer') {
                line.push(new TextRun({ text: `Trả lời: ${answer.text || '(trống)'}`, size: 20 }));
            } else if (q.type === 'true_false') {
                line.push(new TextRun({
                    text: `Đáp án: ${(answer.statements || []).map((s, i) => `${String.fromCharCode(97 + i)}=${s ? 'Đ' : 'S'}`).join(', ')}`,
                    size: 20
                }));
            } else {
                line.push(new TextRun({ text: `Đáp án: ${answer.selected || '(trống)'}`, size: 20 }));
            }
            line.push(new TextRun({
                text: answer && answer.is_correct ? '   ✔ đúng' : '   ✘ sai',
                bold: true,
                color: answer && answer.is_correct ? '008000' : 'C00000',
                size: 20
            }));
            children.push(new Paragraph({ children: [new TextRun({ text: `Câu ${displayIndex + 1}. `, bold: true, size: 20 }), ...line] }));
        });
    }

    const doc = new Document({
        creator: 'FocusGuard',
        title: title || 'Đề thi FocusGuard',
        description: `Xuất lúc ${getVietnamTimeString()}`,
        // Arial: font có sẵn trên mọi máy, hiển thị đúng dấu tiếng Việt
        styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
        sections: [{ properties: {}, children }]
    });
    return Packer.toBuffer(doc);
}

/**
 * Phiếu xác nhận bài làm của thí sinh (bố cục: họ tên · SBD · thời gian nộp ·
 * chi tiết phương án đã chọn · chữ ký thí sinh + 2 giám thị).
 */
async function buildConfirmationDocx({ bank, session, order }) {
    const questions = bank?.questions || [];
    const answers = session?.exam_result?.answers || [];
    const indexed = order && order.length
        ? order.map((idx) => ({ q: questions[idx], sourceIndex: idx })).filter((x) => x.q)
        : questions.map((q, idx) => ({ q, sourceIndex: idx }));

    const letters = (idxList) => (idxList || []).map((i) => String.fromCharCode(65 + i)).join(' và ');
    const answerText = (a, q) => {
        if (!a) return '(trống)';
        const type = a.type || q.type || 'single_choice';
        if (type === 'short_answer' || type === 'essay') return a.text || '(trống)';
        if (type === 'true_false') return (a.statements || []).map((v, i) => `${String.fromCharCode(97 + i)}=${v ? 'Đ' : 'S'}`).join(', ') || '(trống)';
        if ((a.selected_list || []).length) {
            return a.selected_list.map((t) => {
                const idx = (q.options || []).indexOf(t);
                return idx >= 0 ? String.fromCharCode(65 + idx) : String(t || '?')[0];
            }).join(' và ');
        }
        return a.selected ? a.selected[0] : '(trống)';
    };
    const correctText = (q) => {
        if (!q) return '';
        if (q.type === 'short_answer' || q.type === 'essay') return q.answer || '';
        if (q.type === 'true_false') return (q.statements || []).map((s, i) => `${String.fromCharCode(97 + i)}=${s.correct ? 'Đ' : 'S'}`).join(', ');
        if ((q.correct_indexes || []).length > 1) return letters(q.correct_indexes);
        return String.fromCharCode(65 + Number(q.correct_index || 0));
    };

    const headerRows = [
        new TableRow({
            children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Họ và tên: ', bold: true, size: 22 }), new TextRun({ text: session?.student_name || '', size: 22 })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'SBD: ', bold: true, size: 22 }), new TextRun({ text: session?.student_id || '', size: 22 })] })] })
            ]
        }),
        new TableRow({
            children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Phòng: ', bold: true, size: 22 }), new TextRun({ text: bank?.room_code || '', size: 22 })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Thời gian nộp: ', bold: true, size: 22 }), new TextRun({ text: session?.exam_result?.submitted_at || '', size: 22 })] })] })
            ]
        })
    ];

    const detailRows = [new TableRow({
        tableHeader: true,
        children: ['Câu', 'Đáp án đã chọn', 'Đáp án đúng', 'Kết quả'].map((t) => new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: t, bold: true, size: 20 })] })],
            shading: { fill: 'E8EEF9' }
        }))
    })];

    indexed.forEach(({ q, sourceIndex }, i) => {
        const a = answers.find((x) => Number(x.source_index) === sourceIndex);
        const result = !a ? 'Chưa trả lời' : a.needs_manual_grading ? 'Chờ chấm' : a.is_correct ? 'Đúng' : 'Sai';
        detailRows.push(new TableRow({
            children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(i + 1), size: 20 })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: answerText(a, q), size: 20 })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: correctText(q), size: 20 })] })] }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: result, bold: true, size: 20 })] })] })
            ]
        }));
    });

    const children = [
        new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'PHIẾU XÁC NHẬN BÀI LÀM CỦA THÍ SINH', bold: true, size: 30 })]
        }),
        new Paragraph({ text: '' }),
        new Table({ width: { size: 100, type: 'pct' }, rows: headerRows }),
        new Paragraph({ text: '' }),
        new Paragraph({ children: [new TextRun({ text: 'CHI TIẾT PHƯƠNG ÁN ĐÃ CHỌN', bold: true, size: 24 })] }),
        new Table({ width: { size: 100, type: 'pct' }, rows: detailRows }),
        new Paragraph({ text: '' }),
        new Paragraph({ text: '' }),
        new Table({
            width: { size: 100, type: 'pct' },
            rows: [
                new TableRow({
                    children: ['XÁC NHẬN CỦA THÍ SINH', 'GIÁM THỊ 1', 'GIÁM THỊ 2'].map((t) => new TableCell({
                        children: [
                            new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: t, bold: true, size: 20 })] }),
                            new Paragraph({ text: '' }),
                            new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '(Ký, ghi rõ họ tên)', italics: true, size: 18 })] }),
                            new Paragraph({ text: '' }),
                            new Paragraph({ text: '' })
                        ]
                    }))
                })
            ]
        })
    ];

    const doc = new Document({
        creator: 'FocusGuard',
        title: 'Phiếu xác nhận bài làm',
        styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
        sections: [{ properties: {}, children }]
    });
    return Packer.toBuffer(doc);
}

module.exports = { buildExamDocx, buildConfirmationDocx, htmlToRuns };
