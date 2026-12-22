/**
 * Edge AI Proctoring Module (MediaPipe Face Mesh 468 landmarks)
 * Implements:
 * - Dual Glass Reflection Filter (bounding box area & centroid distance against primary face)
 * - Center-Locking Mechanism (locks onto primary candidate closest to center)
 * - Head Pose Estimation (headX / headYawRatio & headY)
 * - EAR (Eye Aspect Ratio) & MAR (Mouth Aspect Ratio) biometrics
 */

export const AI_THRESHOLDS = {
  CONFIRM_DURATION_MS: 250, // điều kiện phải giữ liên tục 0.25s -> phản hồi gần như tức thì
  BIOMETRIC_CONFIRM_DURATION_MS: 600, // sinh trắc cần lâu hơn để loại trừ chớp mắt bình thường
  MIN_CONFIRM_FRAMES: 3, // tối thiểu 3 frame để không bắt nhầm 1 frame nhiễu
  MAX_MISS_FRAMES: 2, // chịu được 2 frame nhiễu liên tiếp, không reset đồng hồ xác nhận giữa chừng
  MULTI_PERSON_DURATION_MS: 150, // phát hiện người thứ 2: báo gần như tức thì
  OBJECT_DETECTION_ENABLED: true, // bật/tắt AI nhận diện vật dụng (điện thoại/tài liệu)
  OBJECT_SCAN_INTERVAL_MS: 800, // quét 1 lần/0.8s để không làm chậm FaceMesh
  OBJECT_SCORE_THRESHOLD: 0.5, // ngưỡng tin cậy phát hiện vật dụng
  OBJECT_ALERT_COOLDOWN_MS: 3000,
  START_GRACE_MS: 5000, // 5 giây ổn định camera & ánh sáng sau khi vào phòng
  DEBOUNCE_DELAY_MS: 800, // 0.8s: chặn spam cùng một loại vi phạm, vẫn đảm bảo phản hồi dưới 1 giây
  FACE_MESH_MAX_FACES: 4, // giữ đủ 4 khuôn mặt để bộ lọc kính và phát hiện nhiều người hoạt động đúng
  FACE_MESH_MIN_DETECTION_CONFIDENCE: 0.5, // hạ xuống mức nhạy nhất: bắt được mặt ở góc nghiêng/ánh sáng yếu
  FACE_MESH_MIN_TRACKING_CONFIDENCE: 0.5, // tracking bám mặt liên tục, không rơi khung giữa các frame
  HEAD_YAW_MAX: 0.38,
  HEAD_Y_MIN: 0.22,
  HEAD_Y_MAX: 0.88,
  EAR_MIN: 0.15,
  MAR_MAX: 0.68,
  MIN_PRIMARY_AREA: 0.008, // hạ từ 0.012: nhận được cả khi thí sinh ngồi xa camera (mặt nhỏ trong khung)
  GLASS_GHOST_AREA: 0.04,
  GLASS_GHOST_DIST: 0.06,
};

const LANDMARKS = {
  NOSE_TIP: 1,
  LEFT_CHEEK: 234,
  RIGHT_CHEEK: 454,
  // 6-point eye contours for EAR
  LEFT_EYE: [33, 160, 158, 133, 153, 144],
  RIGHT_EYE: [362, 385, 387, 263, 373, 380],
  // Mouth inner/outer landmarks for MAR
  MOUTH_TOP: 13,
  MOUTH_BOTTOM: 14,
  MOUTH_LEFT: 78,
  MOUTH_RIGHT: 308,
};

function euclideanDist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function computeFaceBoundingBox(landmarks) {
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const pt of landmarks) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const width = Math.max(maxX - minX, 0);
  const height = Math.max(maxY - minY, 0);
  return {
    area: width * height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/**
 * Computes Eye Aspect Ratio (EAR) averaged across left and right eyes.
 */
export function computeEAR(landmarks) {
  const calcSingleEye = (indices) => {
    const [p1, p2, p3, p4, p5, p6] = indices.map((i) => landmarks[i]);
    const vertical1 = euclideanDist(p2, p6);
    const vertical2 = euclideanDist(p3, p5);
    const horizontal = Math.max(euclideanDist(p1, p4), 1e-5);
    return (vertical1 + vertical2) / (2 * horizontal);
  };
  return (calcSingleEye(LANDMARKS.LEFT_EYE) + calcSingleEye(LANDMARKS.RIGHT_EYE)) / 2;
}

/**
 * Computes Mouth Aspect Ratio (MAR) to detect sustained talking/whispering.
 */
export function computeMAR(landmarks) {
  const vertical = euclideanDist(landmarks[LANDMARKS.MOUTH_TOP], landmarks[LANDMARKS.MOUTH_BOTTOM]);
  const horizontal = Math.max(
    euclideanDist(landmarks[LANDMARKS.MOUTH_LEFT], landmarks[LANDMARKS.MOUTH_RIGHT]),
    1e-5
  );
  return vertical / horizontal;
}

/**
 * Center-Locking + Dual Glass Reflection Filter:
 * 1. Filters tiny noise detections (< MIN_PRIMARY_AREA).
 * 2. Selects primary face closest to center weighted by area.
 * 3. Suppresses secondary ghost reflections from glasses (area < 0.04 && centroidDist < 0.06).
 */
export function filterAndLockFaces(multiFaceLandmarks = []) {
  const candidates = multiFaceLandmarks
    .map((landmarks) => ({ landmarks, box: computeFaceBoundingBox(landmarks) }))
    .filter((item) => item.box.area >= AI_THRESHOLDS.MIN_PRIMARY_AREA);

  if (candidates.length === 0) {
    return { primaryFace: null, validFaceCount: 0 };
  }

  // Center-Locking: score faces by proximity to center (0.5, 0.5) and size
  candidates.sort((a, b) => {
    const distA = Math.hypot(a.box.cx - 0.5, a.box.cy - 0.5);
    const distB = Math.hypot(b.box.cx - 0.5, b.box.cy - 0.5);
    return (distA - a.box.area * 0.5) - (distB - b.box.area * 0.5);
  });

  const primary = candidates[0];
  const validFaces = [primary];

  for (let i = 1; i < candidates.length; i++) {
    const secondary = candidates[i];
    const centroidDist = Math.hypot(
      secondary.box.cx - primary.box.cx,
      secondary.box.cy - primary.box.cy
    );
    const isGlassGhost =
      secondary.box.area < AI_THRESHOLDS.GLASS_GHOST_AREA &&
      centroidDist < AI_THRESHOLDS.GLASS_GHOST_DIST;

    if (!isGlassGhost) {
      validFaces.push(secondary);
    }
  }

  return {
    primaryFace: primary.landmarks,
    validFaceCount: validFaces.length,
  };
}

/**
 * Evaluates a single frame of MediaPipe landmarks and returns biometrics + boolean flags.
 */
export function evaluateFrame(multiFaceLandmarks) {
  const { primaryFace, validFaceCount } = filterAndLockFaces(multiFaceLandmarks);

  if (!primaryFace) {
    return {
      faceCount: 0,
      isAbsent: true,
      isMultiPerson: false,
      isUnfocused: false,
      isSpeakingOrDrowsy: false,
      metrics: { head_x: null, head_y: null, ear: null, mar: null, face_count: 0 },
    };
  }

  const nose = primaryFace[LANDMARKS.NOSE_TIP];
  const lCheek = primaryFace[LANDMARKS.LEFT_CHEEK];
  const rCheek = primaryFace[LANDMARKS.RIGHT_CHEEK];

  const cheekSpan = Math.max(Math.abs(rCheek.x - lCheek.x), 0.08);
  const headX = (Math.abs(nose.x - lCheek.x) - Math.abs(nose.x - rCheek.x)) / cheekSpan;
  const headY = nose.y;
  const ear = computeEAR(primaryFace);
  const mar = computeMAR(primaryFace);

  const isUnfocused =
    headY > AI_THRESHOLDS.HEAD_Y_MAX ||
    headY < AI_THRESHOLDS.HEAD_Y_MIN ||
    Math.abs(headX) > AI_THRESHOLDS.HEAD_YAW_MAX;

  const isSpeakingOrDrowsy = mar > AI_THRESHOLDS.MAR_MAX || ear < AI_THRESHOLDS.EAR_MIN;

  return {
    faceCount: validFaceCount,
    isAbsent: false,
    isMultiPerson: validFaceCount > 1,
    isUnfocused,
    isSpeakingOrDrowsy,
    reasonBiometric: mar > AI_THRESHOLDS.MAR_MAX
      ? 'Phát hiện khẩu hình mở rộng liên tục (nghi ngờ trao đổi/nhắc bài).'
      : 'Phát hiện mắt nhắm kéo dài hoặc cúi mắt khỏi màn hình.',
    metrics: {
      head_x: Number(headX.toFixed(3)),
      head_y: Number(headY.toFixed(3)),
      ear: Number(ear.toFixed(3)),
      mar: Number(mar.toFixed(3)),
      face_count: validFaceCount,
    },
  };
}
