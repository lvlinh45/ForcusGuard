/**
 * Test 1 phiên/SBD + giải phóng phiên. Chạy: node tests/test_session_single.mjs
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'frontend', 'node_modules', '.package-lock.json'));
const { io } = require('socket.io-client');

const BASE = process.env.FG_BASE || 'http://192.168.1.3:5000';
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
}
const SID = 'P1-01', PWD = '111';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(p, body, token) {
  const r = await fetch(BASE + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
function openSocket(token) {
  return io(BASE, { auth: { token }, transports: ['websocket'], reconnection: false });
}
function joined(sock) {
  return new Promise((resolve) => sock.on('connect', () => {
    sock.emit('join_session', { role: 'student', room_code: 'PHONG1' });
    setTimeout(resolve, 600);
  }));
}

let pass = 0, fail = 0;
const check = (cond, name, extra = '') => {
  console.log((cond ? 'PASS' : 'FAIL'), name, extra);
  pass += cond ? 1 : 0; fail += cond ? 0 : 1;
};

const login = await post('/api/student/auth', { student_id: SID, password: PWD });
check(login.status === 200 && login.body.token, 'Đăng nhập thí sinh');
const token = login.body.token;

const s1 = openSocket(token);
await joined(s1);
check(s1.connected, 'Kết nối 1 mở được phiên');

let releasedOn1 = null;
s1.on('session_released', (p) => { releasedOn1 = p?.message || 'released'; });

const s2 = openSocket(token);
await joined(s2);
await wait(1200);
check(s2.connected, 'Kết nối 2 là phiên hợp lệ duy nhất');
check(!s1.connected, 'Kết nối 1 bị đá khi đăng nhập trùng');
check(Boolean(releasedOn1), 'Kết nối 1 nhận thông báo session_released', releasedOn1 || '');

let releasedOn2 = null;
s2.on('session_released', (p) => { releasedOn2 = p?.message || 'released'; });

const admin = await post('/api/admin/login', { username: 'gv1', password: 'proctor@2026' });
const rel = await post(`/api/students/${SID}/lock`, { room_code: 'PHONG1', release: true }, admin.body.token);
check(rel.status === 200 && rel.body.released === true, 'Giám thị giải phóng phiên qua API', `st=${rel.status}`);

await wait(1000);
check(Boolean(releasedOn2), 'Kết nối hiện tại nhận session_released khi giải phóng', releasedOn2 || '');

const relogin = await post('/api/student/auth', { student_id: SID, password: PWD });
check(relogin.status === 200 && relogin.body.token, 'Đăng nhập lại sau khi giải phóng');
s1.disconnect(); s2.disconnect();
await post(`/api/students/${SID}/lock`, { room_code: 'PHONG1', release: true }, admin.body.token);
await wait(300);

console.log(`\n== ${pass} PASS / ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
