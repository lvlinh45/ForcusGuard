/**
 * Sau khi thí sinh nộp bài sớm, giám sát vẫn phải ghi nhận vi phạm cho đến hết giờ.
 * Chạy: FG_BASE=http://127.0.0.1:5000 node tests/test_post_submit_monitoring.mjs
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'frontend', 'node_modules', '.package-lock.json'));
const { io } = require('socket.io-client');

const BASE = process.env.FG_BASE || 'http://127.0.0.1:5000';
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (cond, name, extra = '') => {
  console.log(cond ? 'PASS' : 'FAIL', name, extra);
  pass += cond ? 1 : 0; fail += cond ? 0 : 1;
};
async function post(p, body, token) {
  const r = await fetch(BASE + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function get(p, token) {
  const r = await fetch(BASE + p, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

const ROOM = 'PHONGTEST_POST';
const admin = (await post('/api/admin/login', { username: env.ADMIN_USER, password: env.ADMIN_PASS })).body.token;
await post('/api/rooms', { room_code: ROOM, venue_name: 'Địa điểm Test Sau Nộp', room_number: 96 }, admin);
await post('/api/admin/accounts', { username: 'gv_post', password: 'Tmp@2026', display_name: 'GV Sau Nộp', role: 'proctor', room_code: ROOM }, admin);
const gv = (await post('/api/admin/login', { username: 'gv_post', password: 'Tmp@2026' })).body.token;
const paper = [{ question: '2 + 2 = ?', type: 'single_choice', options: ['3', '4', '5'], correct_index: 1 }];
await post('/api/questions/import', {
  filename: 'mini.json', save: true, mode: 'replace', code_count: 1, shuffle_options: false,
  file_base64: Buffer.from(JSON.stringify(paper)).toString('base64'),
}, gv);
await post('/api/accounts', { student_id: 'POST-01', password: '111', student_name: 'HS Sau Nộp', student_class: '11A1', student_school: 'THPT Hải Lăng' }, gv);
await post('/api/exam/schedule', { start_at: '', duration_minutes: 10 }, gv);

const login = await post('/api/student/auth', { student_id: 'POST-01', password: '111' });
const token = login.body.token;
const socket = io(BASE, { auth: { token }, transports: ['websocket'], reconnection: false });
await new Promise((resolve) => socket.on('connect', () => { socket.emit('join_session', { role: 'student', room_code: ROOM }); setTimeout(resolve, 600); }));
check(socket.connected, 'Thí sinh kết nối socket');

const exam = await get('/api/get-exam/POST-01', token);
const q = (exam.body.exam || [])[0];
const sub = await post('/api/exam/submit', {
  exam_code: exam.body.exam_code,
  answers: [{ source_index: q.source_index, type: 'single_choice', selected_answer: q.options[1] }],
}, token);
check(sub.status === 200 && sub.body.result?.score === 10, 'Nộp bài sớm thành công', `score=${sub.body.result?.score}`);

const before = await get('/api/logs', gv);
const beforeCount = (before.body || []).length;
// Sau khi đã nộp: gửi đúng sự kiện vi phạm như trình duyệt thí sinh
socket.emit('send_violation', {
  violation_type: 'LIẾC NGANG', details: 'Vi phạm sau khi đã nộp bài (test).', metrics: { gx: 0.6 },
});
await wait(1500);
const after = await get('/api/logs', gv);
const logs = after.body || [];
check(logs.length === beforeCount + 1, 'Vi phạm sau khi nộp vẫn được ghi nhật ký', `${beforeCount} → ${logs.length}`);
check(logs.some((l) => l.violation_type === 'LIẾC NGANG' && l.student_id === 'POST-01'), 'Đúng thí sinh và loại vi phạm');
const session = await get('/api/student/session', token);
check(session.body.has_submitted === true, 'Phiên vẫn ở trạng thái đã nộp', String(session.body.status));

socket.disconnect();
console.log(`\n== ${pass} PASS / ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
