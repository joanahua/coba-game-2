// src/road.js
// Kurva rute Simpang Lima -> tanjakan & belokan Tembalang (Three.js compatible)

export const ROUTE_CHECKPOINTS = [
  { id: 'simpang_lima', name: 'Simpang Lima', distance: 0,    gradeHint: 'datar' },
  { id: 'tugu_muda',    name: 'Tugu Muda',    distance: 1400, gradeHint: 'datar' },
  { id: 'jatingaleh',   name: 'Jatingaleh',   distance: 3200, gradeHint: 'tanjakan awal' },
  { id: 'tembalang_s',  name: 'Ngesrep',      distance: 4600, gradeHint: 'nanjak curam' },
  { id: 'tembalang_u',  name: 'Undip Tembalang', distance: 6200, gradeHint: 'belokan & puncak' },
];

export const ROAD_CONFIG = {
  totalLength: 6200,   // meter
  laneCount: 3,        // 3 lajur utama (+ bahu jalan buat nyisi)
  laneWidth: 3.4,      // meter per lajur
  shoulderWidth: 1.4,  // celah nyisi pinggir
};

// Kontrol titik [distance, xOffset, elevationY]
const CONTROL_NODES = [
  [0,    0,    0],
  [700,  28,   1.5],
  [1400, -18,   3.0],
  [2200, 12,    8.0],
  [3200, -34,   22.0], // mulai masuk koridor Jatingaleh
  [3900, 18,    48.0], // tanjakan naik
  [4600, -45,   82.0], // tikungan + tanjakan Ngesrep
  [5400, 32,    114.0],
  [6200, 0,     132.0], // puncak Tembalang
];

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluasi posisi tengah jalan, arah tangent (yaw), gradien tanjakan, lan banking.
 * @param {number} distance - jarak tempuh dalam meter
 */
export function sampleRoad(distance = 0) {
  const s = ((distance % ROAD_CONFIG.totalLength) + ROAD_CONFIG.totalLength) % ROAD_CONFIG.totalLength;

  let i = 0;
  while (i < CONTROL_NODES.length - 2 && s > CONTROL_NODES[i + 1][0]) {
    i++;
  }

  const [s0, x0, y0] = CONTROL_NODES[i];
  const [s1, x1, y1] = CONTROL_NODES[i + 1];
  const span = Math.max(1, s1 - s0);
  const t = smoothstep(s0, s1, s);

  const centerX = x0 + (x1 - x0) * t;
  const elevationY = y0 + (y1 - y0) * t;

  // Hitung turunan lokal buat yaw tikungan, grade tanjakan, lan banking tipis
  const ds = 8;
  const sNext = Math.min(ROAD_CONFIG.totalLength, s + ds);
  const sPrev = Math.max(0, s - ds);

  const pNext = rawPointAt(sNext);
  const pPrev = rawPointAt(sPrev);

  const dx = pNext.x - pPrev.x;
  const dy = pNext.y - pPrev.y;
  const dz = Math.max(0.001, sNext - sPrev);

  const yaw = Math.atan2(dx, dz);
  const grade = dy / dz; // positif = nanjak, negatif = mudhun
  const pitch = Math.atan(grade);

  // Perkiraan kelengkungan buat banking ala jalan layang/tanjakan
  const curvature = (pNext.x - 2 * centerX + pPrev.x) / (ds * ds);
  const bankRoll = Math.max(-0.08, Math.min(0.08, -curvature * 45));

  return {
    distance: s,
    centerX,
    elevationY,
    yaw,
    pitch,
    grade,
    bankRoll,
    checkpoint: getCheckpointAt(s),
  };
}

function rawPointAt(s) {
  let i = 0;
  while (i < CONTROL_NODES.length - 2 && s > CONTROL_NODES[i + 1][0]) {
    i++;
  }
  const [s0, x0, y0] = CONTROL_NODES[i];
  const [s1, x1, y1] = CONTROL_NODES[i + 1];
  const t = smoothstep(s0, s1, s);
  return {
    x: x0 + (x1 - x0) * t,
    y: y0 + (y1 - y0) * t,
  };
}

/**
 * Konversi koordinat lajur (-1.35 .. +1.35) dadi posisi dunia (x, y, z) + orientasi.
 * @param {number} distance
 * @param {number} laneOffset - 0 = tengah, -1 = kiri, +1 = kanan, ±1.35 = bahu nyisi
 */
export function roadToWorld(distance, laneOffset = 0) {
  const road = sampleRoad(distance);
  const totalHalfWidth = (ROAD_CONFIG.laneCount * ROAD_CONFIG.laneWidth) * 0.5 + ROAD_CONFIG.shoulderWidth;
  const lateral = laneOffset * (totalHalfWidth * 0.72);

  const cosYaw = Math.cos(road.yaw);
  const sinYaw = Math.sin(road.yaw);

  const x = road.centerX + lateral * cosYaw;
  const z = road.distance - lateral * sinYaw;
  const y = road.elevationY + lateral * Math.sin(road.bankRoll) * 0.4;

  return {
    x,
    y,
    z,
    yaw: road.yaw,
    pitch: road.pitch,
    bankRoll: road.bankRoll,
    grade: road.grade,
    checkpoint: road.checkpoint,
  };
}

export function getCheckpointAt(distance) {
  let current = ROUTE_CHECKPOINTS[0];
  for (const cp of ROUTE_CHECKPOINTS) {
    if (distance >= cp.distance) current = cp;
  }
  return current;
}

/**
 * Faktor kecepatan berdasarkan tanjakan Tembalang (0.72 pas nanjak abot, 1.08 pas mudhun).
 */
export function getGradeSpeedFactor(grade) {
  const clamped = Math.max(-0.18, Math.min(0.22, grade));
  return Math.max(0.7, Math.min(1.12, 1 - clamped * 1.35));
}
