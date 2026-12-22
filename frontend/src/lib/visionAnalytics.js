/**
 * FocusGuard — Edge AI Vision Analytics (MediaPipe Face Mesh 468/478)
 * Chạy hoàn toàn trên trình duyệt; KHÔNG gửi ảnh/video thô lên máy chủ.
 * Bổ sung so với bản cũ: hướng nhìn mắt (iris), độ cúi đầu tương đối,
 * miễn trừ "nhìn xuống giấy khi viết", che mặt, ngủ gật, liếc ngang lặp lại.
 */
export const VISION_CONFIG = {
  START_GRACE_MS: 5000,
  CONFIRM_MS: 250,
  BIOMETRIC_CONFIRM_MS: 600,
  MULTI_CONFIRM_MS: 150,
  MIN_FRAMES: 3,
  MAX_MISS_FRAMES: 2,

  // Hướng nhìn (gx, gy chuẩn hoá theo độ dài mắt, -1..1)
  GAZE_X: 0.42,          // liếc trái/phải
  GAZE_SUSTAIN_MS: 650,  // giữ 0.65s mới báo
  GAZE_REPEAT_WINDOW_MS: 1500,
  GAZE_REPEAT_COUNT: 2,

  // Cúi đầu (chênh pitch so với tư thế ban đầu)
  PITCH_DOWN: 0.055,
  DOWN_SUSTAIN_MS: 1800,
  DOWN_LONG_MS: 6000,
  LOOK_UP_INTERVAL_MS: 4000, // khi viết phải ngước lên lại ít nhất mỗi 4s

  // Che mặt / mất mặt / nhiều người
  OCCLUDE_AREA_RATIO: 0.55,
  OCCLUDE_MS: 800,
  HEAD_YAW: 0.38,
  EAR_MIN: 0.15,
  MAR_MAX: 0.68,
  COOLDOWN_MS: 4000,
};

const P = {
  NOSE: 1, L_CHEEK: 234, R_CHEEK: 454,
  L_EYE_OUT: 33, L_EYE_IN: 133, R_EYE_IN: 362, R_EYE_OUT: 263,
  L_IRIS: 468, R_IRIS: 473,
  MOUTH_TOP: 13, MOUTH_BOTTOM: 14, MOUTH_L: 78, MOUTH_R: 308,
  L_EYE_UP: 159, L_EYE_DOWN: 145, R_EYE_UP: 386, R_EYE_DOWN: 374,
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function boxOf(landmarks) {
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const p of landmarks) {
    if (!Number.isFinite(p?.x)) continue;
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, w: Math.max(maxX - minX, 0), h: Math.max(maxY - minY, 0),
    area: Math.max(maxX - minX, 0) * Math.max(maxY - minY, 0),
    cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** Chọn khuôn mặt thật: bỏ nhiễu nhỏ, loại bóng kính, khóa vào mặt gần giữa khung. */
export function lockPrimaryFace(faces = []) {
  const candidates = faces
    .filter((f) => f && f.length > 400)
    .map((f) => ({ lm: f, box: boxOf(f) }))
    .filter((c) => c.box.area >= 0.008);
  if (!candidates.length) return { primary: null, count: 0 };
  candidates.sort((a, b) => {
    const sa = Math.hypot(a.box.cx - .5, a.box.cy - .5) - a.box.area * .5;
    const sb = Math.hypot(b.box.cx - .5, b.box.cy - .5) - b.box.area * .5;
    return sa - sb;
  });
  const primary = candidates[0];
  let count = 1;
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i];
    const d = Math.hypot(c.box.cx - primary.box.cx, c.box.cy - primary.box.cy);
    if (!(c.box.area < 0.04 && d < 0.06)) count++; // không tính bóng phản chiếu qua kính
  }
  return { primary: primary.lm, count, box: primary.box };
}

function gazeOf(lm) {
  const le = mid(lm[P.L_EYE_OUT], lm[P.L_EYE_IN]);
  const re = mid(lm[P.R_EYE_IN], lm[P.R_EYE_OUT]);
  const lw = Math.max(dist(lm[P.L_EYE_OUT], lm[P.L_EYE_IN]), 1e-4);
  const rw = Math.max(dist(lm[P.R_EYE_IN], lm[P.R_EYE_OUT]), 1e-4);
  const hasIris = Boolean(lm[P.L_IRIS] && lm[P.R_IRIS]);
  if (hasIris) {
    const gx = ((lm[P.L_IRIS].x - le.x) / lw + (lm[P.R_IRIS].x - re.x) / rw) / 2;
    const gy = ((lm[P.L_IRIS].y - le.y) / lw + (lm[P.R_IRIS].y - re.y) / rw) / 2;
    return { gx, gy, available: true };
  }
  // Fallback 468 điểm: dùng độ lệch tâm mắt so với hộp mặt (khi không có iris)
  const eyeMidY = (le.y + re.y) / 2;
  return { gx: 0, gy: (eyeMidY - 0.5) / 0.25, available: false };
}

function earOf(lm) {
  // EAR đúng: (|p2-p6| + |p3-p5|) / (2*|p1-p4|) với p1..p6 theo vùng mắt.
  const one = ([p1, p2, p3, p4, p5, p6]) => {
    const v = [lm[p1], lm[p2], lm[p3], lm[p4], lm[p5], lm[p6]];
    return (dist(v[1], v[5]) + dist(v[2], v[4])) / (2 * Math.max(dist(v[0], v[3]), 1e-5));
  };
  return (one([33, 160, 158, 133, 153, 144]) + one([362, 385, 387, 263, 373, 380])) / 2;
}
function marOf(lm) {
  return dist(lm[P.MOUTH_TOP], lm[P.MOUTH_BOTTOM]) /
    Math.max(dist(lm[P.MOUTH_L], lm[P.MOUTH_R]), 1e-5);
}
function yawOf(lm) {
  const span = Math.max(Math.abs(lm[P.R_CHEEK].x - lm[P.L_CHEEK].x), 0.08);
  return (Math.abs(lm[P.NOSE].x - lm[P.L_CHEEK].x) - Math.abs(lm[P.NOSE].x - lm[P.R_CHEEK].x)) / span;
}

/** Tư thế đầu tương đối: khoảng cách mũi–mắt chia cho chiều cao mặt. */
function pitchOf(lm, box) {
  const eyeY = (lm[P.L_EYE_OUT].y + lm[P.R_EYE_OUT].y) / 2;
  return (lm[P.NOSE].y - eyeY) / Math.max(box.h, 1e-4);
}
export function createVisionTracker() {
  const state = {
    startedAt: 0,
    baseline: null,       // pitch & area lấy trong 5s đầu (ổn định camera)
    lastUpAt: 0,
    downSince: 0,
    streaks: {}, starts: {}, misses: {}, firing: {}, lastAt: {},
    gazeHits: [],         // các lần liếc ngang gần đây để bắt kiểu liếc ngắt quãng
    gazeBurstStart: 0,
    gazeBurstCounted: false,
  };

  const streak = (key, ok, now, ms, onFire, minFrames = VISION_CONFIG.MIN_FRAMES) => {
    if (ok) {
      state.misses[key] = 0;
      if (!state.starts[key]) state.starts[key] = now;
      state.streaks[key] = (state.streaks[key] || 0) + 1;
      const held = now - state.starts[key];
      if (!state.firing[key] && state.streaks[key] >= minFrames && held >= ms) {
        state.firing[key] = true;
        onFire();
      }
    } else {
      state.misses[key] = (state.misses[key] || 0) + 1;
      if (state.misses[key] < VISION_CONFIG.MAX_MISS_FRAMES) return;
      state.streaks[key] = 0; state.starts[key] = 0; state.firing[key] = false;
      if (key === 'down') { state.downSince = 0; }
    }
  };

  const fire = (events, key, type, reason, metrics) => {
    const now = metrics.now || 0;
    if (now - (state.lastAt[key] || 0) < VISION_CONFIG.COOLDOWN_MS) return;
    state.lastAt[key] = now;
    events.push({ type, reason, metrics });
  };

  return {
    reset(now = Date.now()) {
      state.startedAt = now;
      state.baseline = null;
      state.lastUpAt = now;
      state.downSince = 0;
      state.gazeHits = [];
      state.gazeBurstStart = 0;
      state.gazeBurstCounted = false;
      for (const k of Object.keys(state.streaks)) {
        state.streaks[k] = 0; state.starts[k] = 0; state.misses[k] = 0; state.firing[k] = 0;
      }
    },

    evaluate(faces = [], now = Date.now()) {
      const events = [];
      const { primary, count, box } = lockPrimaryFace(faces);
      const telemetry = { face_count: count, now, gx: null, gy: null, pitch: null, ear: null, mar: null, yaw: null, area: null };

      if (!primary) {
        streak('absent', true, now, VISION_CONFIG.CONFIRM_MS, () =>
          fire(events, 'absent', 'RỜI KHUNG HÌNH', 'Không phát hiện khuôn mặt thí sinh (rời vị trí hoặc che camera).', telemetry));
        return { events, telemetry, faceCount: 0 };
      }
      // Có mặt lại → reset trạng thái vắng mặt ngay
      state.streaks.absent = 0; state.starts.absent = 0; state.firing.absent = false; state.misses.absent = 0;

      const gaze = gazeOf(primary);
      const pitch = pitchOf(primary, box);
      const yaw = yawOf(primary);
      const ear = earOf(primary);
      const mar = marOf(primary);
      Object.assign(telemetry, {
        gx: Number(gaze.gx.toFixed(3)), gy: Number(gaze.gy.toFixed(3)),
        pitch: Number(pitch.toFixed(3)), yaw: Number(yaw.toFixed(3)),
        ear: Number(ear.toFixed(3)), mar: Number(mar.toFixed(3)),
        area: Number(box.area.toFixed(4)),
      });

      // Hiệu chuẩn 5s đầu để tránh bắt nhầm người ngồi xa/gần camera khác nhau
      if (!state.baseline) {
        state.baseline = { pitch, area: box.area };
        state.lastUpAt = now;
        return { events, telemetry, faceCount: count };
      }
      if (now - state.startedAt < VISION_CONFIG.START_GRACE_MS) return { events, telemetry, faceCount: count };

      streak('multi', count > 1, now, VISION_CONFIG.MULTI_CONFIRM_MS, () =>
        fire(events, 'multi', 'NHIỀU NGƯỜI TRONG KHUNG HÌNH',
          `Phát hiện ${count} khuôn mặt hợp lệ sau bộ lọc kính mắt.`, telemetry), 2);

      const pitchDelta = pitch - state.baseline.pitch;
      const isDown = pitchDelta > VISION_CONFIG.PITCH_DOWN;
      if (isDown) {
        if (!state.downSince) state.downSince = now;
        if (now - state.lastUpAt > VISION_CONFIG.LOOK_UP_INTERVAL_MS && now - state.downSince > VISION_CONFIG.DOWN_SUSTAIN_MS) {
          fire(events, 'down', 'CÚI XUỐNG', 'Nhìn xuống giấy/điện thoại kéo dài mà không ngước lên.', telemetry);
        }
        if (now - state.downSince > VISION_CONFIG.DOWN_LONG_MS) {
          fire(events, 'downLong', 'CÚI LÂU', 'Cúi đầu liên tục quá 6 giây, nghi ngờ xem tài liệu hoặc điện thoại.', telemetry);
        }
      } else {
        state.lastUpAt = now;
        state.downSince = 0;
      }

      // Liếc ngang: mắt liếc sang trái/phải trong khi đầu vẫn hướng thẳng
      const gazeSide = gaze.available && Math.abs(gaze.gx) >= VISION_CONFIG.GAZE_X && Math.abs(yaw) < VISION_CONFIG.HEAD_YAW;
      if (gazeSide && !state.gazeBurstStart) { state.gazeBurstStart = now; state.gazeBurstCounted = false; }
      if (gazeSide && !state.gazeBurstCounted && now - state.gazeBurstStart >= 120) {
        state.gazeHits.push(now); state.gazeBurstCounted = true;
      }
      if (!gazeSide && state.gazeBurstStart) { state.gazeBurstStart = 0; state.gazeBurstCounted = false; }
      streak('gaze', gazeSide, now, VISION_CONFIG.GAZE_SUSTAIN_MS, () => {
        state.gazeHits.push(now);
        fire(events, 'gaze', 'LIẾC NGANG', 'Mắt liếc sang trái/phải kéo dài, nghi ngờ nhìn bài khác.', telemetry);
      });
      state.gazeHits = state.gazeHits.filter((t) => now - t <= VISION_CONFIG.GAZE_REPEAT_WINDOW_MS);
      if (state.gazeHits.length >= VISION_CONFIG.GAZE_REPEAT_COUNT && !state.firing.gazeRepeat) {
        state.firing.gazeRepeat = true;
        fire(events, 'gazeRepeat', 'LIẾC NGANG LẶP LẠI', 'Liếc ngang nhiều lần trong thời gian ngắn.', telemetry);
      }
      if (state.gazeHits.length === 0) state.firing.gazeRepeat = false;

      streak('yaw', Math.abs(yaw) > VISION_CONFIG.HEAD_YAW, now, VISION_CONFIG.CONFIRM_MS, () =>
        fire(events, 'yaw', 'KHÔNG TẬP TRUNG', 'Thí sinh quay đầu lệch hướng màn hình.', telemetry));

      streak('occlude', box.area < state.baseline.area * VISION_CONFIG.OCCLUDE_AREA_RATIO, now, VISION_CONFIG.OCCLUDE_MS, () =>
        fire(events, 'occlude', 'CHE MẶT / CHE CAMERA', 'Khuôn mặt bị che khuất hoặc áp sát camera.', telemetry));

      const bio = mar > VISION_CONFIG.MAR_MAX || ear < VISION_CONFIG.EAR_MIN;
      streak('bio', bio, now, VISION_CONFIG.BIOMETRIC_CONFIRM_MS, () =>
        fire(events, 'bio', mar > VISION_CONFIG.MAR_MAX
          ? 'CẢNH BÁO SINH TRẮC (EAR/MAR)' : 'NGỦ GẬT',
        mar > VISION_CONFIG.MAR_MAX
          ? 'Khẩu hình mở rộng liên tục (nghi ngờ trao đổi/nhắc bài).'
          : 'Mắt nhắm kéo dài (buồn ngủ hoặc cố tình không nhìn đề).', telemetry));

      return { events, telemetry, faceCount: count };
    },
  };
}
