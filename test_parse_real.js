const fs = require('fs');
const path = require('path');
const { parseExamFile } = require('./backend/src/services/examDocService');

const file = process.argv[2] || 'C:/Users/Nguyen Ngoc Anh Quan/Downloads/De_Kiem_Tra_CKI_Vat_Li_11_THPT_Hai_Lang_Ma_De_1104-v2.docx';
const buffer = fs.readFileSync(file);
(async () => {
  try {
    const r = await parseExamFile({ buffer, filename: path.basename(file), roomCode: 'TEST' });
    const stats = {};
    for (const q of r.questions) stats[q.type] = (stats[q.type] || 0) + 1;
    const withImg = r.questions.filter(q => /<img/i.test(q.question) || (q.options || []).some(o => /<img/i.test(o))).length;
    console.log(JSON.stringify({
      file: path.basename(file), format: r.format, count: r.questions.length, stats, withImg,
      warnings: r.warnings.slice(0, 12),
      first: r.questions.slice(0, 3).map(q => ({ n: q.source_number, type: q.type, stem: String(q.question).replace(/<[^>]+>/g,'').slice(0,90), opts: (q.options||[]).length, stmts: (q.statements||[]).length, ans: q.answer }))
    }, null, 2));
  } catch (e) { console.error('PARSE ERROR:', e.message); process.exit(1); }
})();
