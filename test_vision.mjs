/**
 * Test thị giác bằng landmark tổng hợp — chạy: node test_vision.mjs
 * Kiểm tra nhiều động tác gian lận và các trường hợp dễ báo oan.
 */
import assert from 'node:assert';
import { createVisionTracker, VISION_CONFIG } from './frontend/src/lib/visionAnalytics.js';

/** Tạo 478 landmark của một khuôn mặt với các tham số điều khiển. */
function makeFace(opts = {}) {
  const {
    cx = 0.5, cy = 0.5, scale = 1,
    gx = 0, gy = 0,           // hướng mắt (-1..1)
    pitch = 0,                 // 0 = bình thường, >0 = cúi xuống
    yaw = 0,                   // 0 = thẳng, >0 = quay phải
    ear = 0.33, mar = 0.4,
    areaScale = 1,
  } = opts;
  const w = 0.15 * scale * areaScale, h = 0.25 * scale * areaScale; // nửa rộng/cao
  const x0 = cx - w, x1 = cx + w, y0 = cy - h, y1 = cy + h;
  const lm = Array.from({ length: 478 }, () => ({ x: cx, y: cy, z: 0 }));
  // viền mặt để bounding box đúng kích thước
  lm[10] = { x: cx, y: y0, z: 0 };
  lm[152] = { x: cx, y: y1, z: 0 };
  lm[234] = { x: x0, y: cy, z: 0 };
  lm[454] = { x: x1, y: cy, z: 0 };
  // mắt: tâm y cách trán 0.32h
  const eyeY = y0 + h * 0.62;
  const eyeHalf = 0.04 * scale;
  const shift = yaw * 0.15 * scale;
  const lOut = { x: cx - 0.10 * scale + shift, y: eyeY };
  const lIn = { x: cx - 0.02 * scale + shift, y: eyeY };
  const rIn = { x: cx + 0.02 * scale + shift, y: eyeY };
  const rOut = { x: cx + 0.10 * scale + shift, y: eyeY };
  Object.assign(lm[33], lOut); Object.assign(lm[133], lIn);
  Object.assign(lm[362], rIn); Object.assign(lm[263], rOut);
  const eo = (eye, half) => {
    // 6 điểm EAR: 33,160,158,133,153,144 với 160/158 trên, 153/144 dưới
    const top = eye.y - ear * half, bot = eye.y + ear * half;
    return { top, bot };
  };
  const le = { x: (lOut.x + lIn.x) / 2, y: eyeY }, re = { x: (rIn.x + rOut.x) / 2, y: eyeY };
  const leo = eo(le, eyeHalf), reo = eo(re, eyeHalf);
  lm[160] = { x: le.x - eyeHalf * 0.5, y: leo.top, z: 0 };
  lm[158] = { x: le.x + eyeHalf * 0.5, y: leo.top, z: 0 };
  lm[153] = { x: le.x + eyeHalf * 0.5, y: leo.bot, z: 0 };
  lm[144] = { x: le.x - eyeHalf * 0.5, y: leo.bot, z: 0 };
  lm[385] = { x: re.x - eyeHalf * 0.5, y: reo.top, z: 0 };
  lm[387] = { x: re.x + eyeHalf * 0.5, y: reo.top, z: 0 };
  lm[373] = { x: re.x + eyeHalf * 0.5, y: reo.bot, z: 0 };
  lm[380] = { x: re.x - eyeHalf * 0.5, y: reo.bot, z: 0 };
  // iris: lệch theo gaze
  lm[468] = { x: le.x + gx * eyeHalf * 2, y: le.y + gy * eyeHalf, z: 0 };
  lm[473] = { x: re.x + gx * eyeHalf * 2, y: re.y + gy * eyeHalf, z: 0 };
  // mũi: đổi theo pitch (cúi xuống mũi hạ xuống so với mắt) và yaw (mũi lệch ngang)
  const noseY = eyeY + h * 0.32 + pitch * 2 * h;
  const noseX = cx + yaw * 0.15 * scale;
  lm[1] = { x: noseX, y: noseY, z: 0 };
  // má
  lm[234] = { x: x0, y: eyeY + h * 0.25, z: 0 };
  lm[454] = { x: x1, y: eyeY + h * 0.25, z: 0 };
  // miệng
  const mY = y0 + h * 1.28;
  const mW = 0.07 * scale;
  lm[78] = { x: cx - mW, y: mY, z: 0 };
  lm[308] = { x: cx + mW, y: mY, z: 0 };
  lm[13] = { x: cx, y: mY - mar * mW, z: 0 };
  lm[14] = { x: cx, y: mY + mar * mW, z: 0 };
  return lm;
}

const frames = (tracker, opts, { from, to, step = 80, extraFaces = [] } = {}) => {
  const events = [];
  for (let t = from; t <= to; t += step) {
    const f = opts === null ? [] : [makeFace(opts), ...extraFaces.map((e) => makeFace(e))];
    const out = tracker.evaluate(f, t);
    events.push(...out.events.map((e) => ({ ...e, at: t })));
  }
  return events;
};
const types = (events) => [...new Set(events.map((e) => e.type))];

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('PASS', name); pass++; }
  catch (e) { console.log('FAIL', name, '→', e.message); fail++; }
}
const fresh = () => { const tr = createVisionTracker(); tr.reset(0); frames(tr, {}, { from: 0, to: 5600 }); return tr; };

test('Bình thường 7 giây — không báo oan', () => {
  const tr = fresh();
  const ev = frames(tr, {}, { from: 5680, to: 12000 });
  assert.deepStrictEqual(types(ev), []);
});

test('Chớp mắt 160ms — không báo', () => {
  const tr = fresh();
  const ev = frames(tr, { ear: 0.05 }, { from: 5680, to: 5840 });
  assert.ok(!types(ev).includes('NGỦ GẬT'));
});

test('Nói chuyện (MAR cao) 1s — báo sinh trắc', () => {
  const tr = fresh();
  const ev = frames(tr, { mar: 0.95 }, { from: 5680, to: 7000 });
  assert.ok(types(ev).includes('CẢNH BÁO SINH TRẮC (EAR/MAR)'), types(ev).join(','));
});

test('Ngủ gật (mắt nhắm >600ms) — báo NGỦ GẬT', () => {
  const tr = fresh();
  const ev = frames(tr, { ear: 0.06 }, { from: 5680, to: 7000 });
  assert.ok(types(ev).includes('NGỦ GẬT'), types(ev).join(','));
});

test('Liếc ngang kéo dài 0.8s — báo LIẾC NGANG', () => {
  const tr = fresh();
  const ev = frames(tr, { gx: 0.55 }, { from: 5680, to: 6800 });
  assert.ok(types(ev).includes('LIẾC NGANG'), types(ev).join(','));
});

test('Liếc ngang ngắt quãng 2 lần — báo LIẾC NGANG LẶP LẠI', () => {
  const tr = fresh();
  let ev = frames(tr, { gx: 0.55 }, { from: 5680, to: 5900 });
  ev = ev.concat(frames(tr, {}, { from: 6000, to: 6200 }));
  ev = ev.concat(frames(tr, { gx: -0.55 }, { from: 6360, to: 6580 }));
  assert.ok(types(ev).includes('LIẾC NGANG LẶP LẠI'), types(ev).join(','));
});

test('Quay đầu mạnh 0.4s — báo KHÔNG TẬP TRUNG (không báo nhầm liếc)', () => {
  const tr = fresh();
  const ev = frames(tr, { yaw: 0.6, gx: 0.5 }, { from: 5680, to: 6500 });
  const t = types(ev);
  assert.ok(t.includes('KHÔNG TẬP TRUNG'), t.join(','));
  assert.ok(!t.includes('LIẾC NGANG'), t.join(','));
});

test('Cúi xuống giấy có ngước lên mỗi 3s — KHÔNG báo oan', () => {
  const tr = fresh();
  let ev = [];
  for (let cycle = 0; cycle < 3; cycle++) {
    const base = 5680 + cycle * 4000;
    ev = ev.concat(frames(tr, { pitch: 0.09 }, { from: base, to: base + 2400 }));
    ev = ev.concat(frames(tr, {}, { from: base + 2520, to: base + 3200 }));
  }
  assert.deepStrictEqual(types(ev), []);
});

test('Cúi xuống liên tục quá 4s không ngước — báo CÚI XUỐNG', () => {
  const tr = fresh();
  const ev = frames(tr, { pitch: 0.09 }, { from: 5680, to: 11000 });
  assert.ok(types(ev).includes('CÚI XUỐNG'), types(ev).join(','));
});

test('Cúi đầu quá 6 giây — thêm CÚI LÂU', () => {
  const tr = fresh();
  const ev = frames(tr, { pitch: 0.09 }, { from: 5680, to: 14000 });
  assert.ok(types(ev).includes('CÚI LÂU'), types(ev).join(','));
});

test('Che mặt / lùi xa bất thường — báo CHE MẶT', () => {
  const tr = fresh();
  const ev = frames(tr, { areaScale: 0.5 }, { from: 5680, to: 7200 });
  assert.ok(types(ev).includes('CHE MẶT / CHE CAMERA'), types(ev).join(','));
});

test('Người thứ 2 trong khung — báo NHIỀU NGƯỜI', () => {
  const tr = fresh();
  const ev = frames(tr, {}, { from: 5680, to: 6400, extraFaces: [{ cx: 0.82, cy: 0.55, scale: 0.9 }] });
  assert.ok(types(ev).includes('NHIỀU NGƯỜI TRONG KHUNG HÌNH'), types(ev).join(','));
});

test('Bóng kính phản chiếu (mặt nhỏ sát mặt chính) — không báo nhầm 2 người', () => {
  const tr = fresh();
  const ev = frames(tr, {}, { from: 5680, to: 7000, extraFaces: [{ cx: 0.51, cy: 0.51, scale: 0.35 }] });
  assert.ok(!types(ev).includes('NHIỀU NGƯỜI TRONG KHUNG HÌNH'), types(ev).join(','));
});

test('Rời khỏi khung hình 0.6s — báo RỜI KHUNG HÌNH', () => {
  const tr = fresh();
  const ev = frames(tr, null, { from: 5680, to: 6400 });
  assert.ok(types(ev).includes('RỜI KHUNG HÌNH'), types(ev).join(','));
});

test('Cấu hình ngưỡng hợp lệ', () => {
  assert.ok(VISION_CONFIG.GAZE_X > 0 && VISION_CONFIG.GAZE_X < 1);
  assert.ok(VISION_CONFIG.DOWN_LONG_MS > VISION_CONFIG.DOWN_SUSTAIN_MS);
});

console.log(`\n== ${pass} PASS / ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);
