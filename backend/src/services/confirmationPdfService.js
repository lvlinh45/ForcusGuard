const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');

// Font Unicode để hiển thị đúng tiếng Việt trong PDF
const FONT_PATH = path.resolve(__dirname, '../assets/arial.ttf');

function clean(text) {
  return String(text ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function lettersOf(indexes) {
  return indexes.map((i) => String.fromCharCode(65 + Number(i))).join(' ');
}

function chosenLabel(answer, question) {
  if (!answer) return '(trống)';
  const type = answer.type || question?.type || 'single_choice';

  if (type === 'short_answer' || type === 'essay') return clean(answer.text) || '(trống)';

  if (type === 'true_false') {
    const picks = answer.statements || [];
    if (!picks.length) return '(trống)';
    // Như mẫu phiếu: chỉ in chữ cái của các phát biểu chọn Đúng (A, B, ...)
    return lettersOf(picks.map((value, i) => (value ? i : -1)).filter((i) => i >= 0));
  }

  if (Array.isArray(answer.selected_list) && answer.selected_list.length) {
    const options = question?.options || [];
    const indexes = answer.selected_list
      .map((value) => options.indexOf(value))
      .filter((index) => index >= 0);
    if (indexes.length) return lettersOf(indexes);
    return answer.selected_list.map((value) => clean(value)).join(' ');
  }

  const selected = clean(answer.selected);
  const options = question?.options || [];
  const matchedIndex = options.findIndex((option) => clean(option) === selected);
  if (matchedIndex >= 0) return String.fromCharCode(65 + matchedIndex);
  return selected || '(trống)';
}

function correctLabel(question) {
  if (!question) return '(không rõ)';
  if (question.type === 'short_answer' || question.type === 'essay') return clean(question.answer) || '(không rõ)';
  if (question.type === 'true_false') {
    const statements = question.statements || [];
    if (!statements.length) return '(không rõ)';
    return lettersOf(statements.map((s, i) => (s.correct ? i : -1)).filter((i) => i >= 0));
  }
  const indexes = question.correct_indexes?.length ? question.correct_indexes : [question.correct_index ?? 0];
  return lettersOf(indexes);
}

function wrapText(text, font, size, maxWidth) {
  const words = clean(text).split(' ').filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

/**
 * Sinh phiếu xác nhận bài làm (PDF, A4 ngang) theo đúng bố cục mẫu:
 * tiêu đề căn giữa, khối thông tin thí sinh, danh sách câu hỏi kèm dòng
 * "=> Phương án chọn: ... | Đáp án đúng: ..." màu xanh, 3 cột chữ ký.
 */
async function buildConfirmationPdf({ bank, session, order }) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);

  const font = await pdf.embedFont(fs.readFileSync(FONT_PATH), { subset: true });
  const black = rgb(0, 0, 0);
  const blue = rgb(0.13, 0.23, 0.72);

  const pageWidth = 842;
  const pageHeight = 595;
  const left = 48;
  const right = 48;
  const contentWidth = pageWidth - left - right;

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 70;

  const draw = (text, x, size = 13, color = black) => {
    page.drawText(text, { x, y, size, font, color });
  };
  const drawCentered = (text, size = 13, color = black) => {
    const width = font.widthOfTextAtSize(text, size);
    draw(text, (pageWidth - width) / 2, size, color);
  };

  drawCentered('PHIẾU XÁC NHẬN BÀI LÀM CỦA THÍ SINH', 20);
  y -= 46;

  const infoLines = [
    `Họ tên thí sinh: ${clean(session?.student_name)}`,
    `Số báo danh (SBD): ${clean(session?.student_id)}`,
    `Thời gian nộp bài: ${clean(session?.exam_result?.submitted_at)}`
  ];
  for (const line of infoLines) {
    draw(line, left, 14);
    y -= 24;
  }

  y -= 14;
  draw('--- CHI TIẾT PHƯƠNG ÁN ĐÃ CHỌN ---', left, 14);
  y -= 32;

  const questions = bank?.questions || [];
  const answers = session?.exam_result?.answers || [];
  const items = order?.length
    ? order.map((idx) => ({ question: questions[idx], source: idx })).filter((item) => item.question)
    : questions.map((question, source) => ({ question, source }));

  const signatureHeight = 70;

  for (let i = 0; i < items.length; i += 1) {
    const { question, source } = items[i];
    const answer = answers.find((entry) => Number(entry.source_index) === source);

    const questionLines = wrapText(`Câu ${i + 1}: ${clean(question.question)}`, font, 13, contentWidth);
    const answerLine = `=> Phương án chọn: ${chosenLabel(answer, question)} | Đáp án đúng: ${correctLabel(question)}`;
    const answerLines = wrapText(answerLine, font, 13, contentWidth);
    const blockHeight = (questionLines.length + answerLines.length) * 18 + 14;

    if (y - blockHeight < signatureHeight + 30) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - 70;
    }

    for (const line of questionLines) {
      draw(line, left, 13);
      y -= 18;
    }
    for (const line of answerLines) {
      draw(line, left, 13, blue);
      y -= 18;
    }
    y -= 14;
  }

  // Ba cột chữ ký, không kẻ khung — đặt ngay dưới nội dung, chừa chỗ ký
  const signatureY = Math.max(96, y - 56);
  const columns = [
    { center: left + contentWidth * 0.17, label: 'Thí sinh ký xác nhận' },
    { center: left + contentWidth * 0.5, label: 'Giám thị 1 ký xác nhận' },
    { center: left + contentWidth * 0.83, label: 'Giám thị 2 ký xác nhận' }
  ];
  for (const column of columns) {
    const labelWidth = font.widthOfTextAtSize(column.label, 13);
    page.drawText(column.label, { x: column.center - labelWidth / 2, y: signatureY, size: 13, font, color: black });
    const hint = '(Ký, ghi rõ họ tên)';
    const hintWidth = font.widthOfTextAtSize(hint, 11);
    page.drawText(hint, { x: column.center - hintWidth / 2, y: signatureY - 22, size: 11, font, color: black });
  }

  return Buffer.from(await pdf.save());
}

module.exports = { buildConfirmationPdf };
