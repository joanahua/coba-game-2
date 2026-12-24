// src/npc.js
// AI lalu lintas, deteksi nyisi/serempet, lan reaksi nesu NPC

import { evaluateNpcReaction } from './semarangan.js';
import { ROAD_CONFIG, roadToWorld } from './road.js';

const LANE_CENTERS = [-0.85, 0, 0.85]; // kiri, tengah, kanan (bahu nyisi di ±1.25)

const ARCHETYPES = [
  { key: 'angkot_nakal', speedKmh: 34, length: 4.4, width: 1.7, color: 0x38bdf8 },
  { key: 'truk_semen',   speedKmh: 26, length: 8.8, width: 2.5, color: 0xfacc15 },
  { key: 'motor_nyisi',  speedKmh: 46, length: 2.1, width: 0.9, color: 0xf43f5e },
  { key: 'mobil_kota',   speedKmh: 40, length: 4.2, width: 1.8, color: 0xe2e8f0 },
];

export class TrafficManager {
  constructor({ count = 28, spanAhead = 260, spanBehind = 45 } = {}) {
    this.count = count;
    this.spanAhead = spanAhead;
    this.spanBehind = spanBehind;
    this.vehicles = [];
    this._initPool();
  }

  _initPool() {
    for (let i = 0; i < this.count; i++) {
      const arch = ARCHETYPES[i % ARCHETYPES.length];
      const laneIndex = i % LANE_CENTERS.length;
      this.vehicles.push({
        id: `npc_${i}`,
        personalityKey: arch.key,
        color: arch.color,
        length: arch.length,
        width: arch.width,
        distance: 40 + i * 16,
        laneIndex,
        laneOffset: LANE_CENTERS[laneIndex],
        targetLaneOffset: LANE_CENTERS[laneIndex],
        speedKmh: arch.speedKmh + (Math.random() * 8 - 4),
        baseSpeedKmh: arch.speedKmh,
        anger: 0,
        isAngry: false,
        behavior: 'keep_lane',
        highBeamTimer: 0,
        reactionCooldown: 0,
        nearMissAwarded: false,
        lastLine: '',
        lastSpeaker: '',
      });
    }
  }

  _respawnAhead(v, playerDistance) {
    const arch = ARCHETYPES[Math.floor(Math.random() * ARCHETYPES.length)];
    const laneIndex = Math.floor(Math.random() * LANE_CENTERS.length);
    v.personalityKey = arch.key;
    v.color = arch.color;
    v.length = arch.length;
    v.width = arch.width;
    v.baseSpeedKmh = arch.speedKmh + (Math.random() * 10 - 5);
    v.speedKmh = v.baseSpeedKmh;
    v.laneIndex = laneIndex;
    v.laneOffset = LANE_CENTERS[laneIndex];
    v.targetLaneOffset = LANE_CENTERS[laneIndex];
    v.distance = playerDistance + 65 + Math.random() * (this.spanAhead - 65);
    v.anger = Math.max(0, v.anger - 25);
    v.isAngry = v.anger >= 65;
    v.behavior = 'keep_lane';
    v.nearMissAwarded = false;
  }

  /**
   * Update posisi NPC, reaksi klakson, lan deteksi interaksi karo pemain.
   * @param {object} ctx
   * @param {number} ctx.dt
   * @param {object} ctx.player - { distance, laneOffset, speedKmh, braking }
   * @param {boolean} ctx.hornPressed
   * @param {number} ctx.hornCooldown
   */
  update({ dt, player, hornPressed = false, hornCooldown = 0 }) {
    const events = [];

    for (const v of this.vehicles) {
      v.reactionCooldown = Math.max(0, v.reactionCooldown - dt);
      v.highBeamTimer = Math.max(0, v.highBeamTimer - dt);

      // Gerak maju NPC
      const speedMps = (v.speedKmh * 1000) / 3600;
      v.distance += speedMps * dt;

      // Daur ulang NPC sing wis adoh ning mburi
      if (v.distance < player.distance - this.spanBehind) {
        this._respawnAhead(v, player.distance);
      }

      const dz = v.distance - player.distance;
      const dxLane = Math.abs(v.laneOffset - player.laneOffset);

      // Respon klakson pemain kanggo NPC ing ngarep
      if (hornPressed && dz > 0 && dz < 42 && dxLane < 0.95 && v.reactionCooldown === 0) {
        const res = evaluateNpcReaction({
          currentAnger: v.anger,
          eventType: 'horn',
          hornCooldown,
          personalityKey: v.personalityKey,
        });
        this._applyReaction(v, res, events, 'horn');
        if (res.behavior === 'yield') {
          const altLane = v.laneIndex === 0 ? 1 : v.laneIndex === 2 ? 1 : 0;
          v.laneIndex = altLane;
          v.targetLaneOffset = LANE_CENTERS[altLane];
        }
      }

      // Perilaku blokir lajur nek NPC lagi nesu
      if (v.behavior === 'block_lane' && dz > 0 && dz < 55) {
        v.targetLaneOffset = player.laneOffset * 0.92;
        v.speedKmh = Math.max(14, v.baseSpeedKmh * 0.65);
      } else if (v.behavior === 'tailgate' && dz < 0 && dz > -28) {
        v.speedKmh = Math.min(82, player.speedKmh + 14);
      } else {
        v.speedKmh += (v.baseSpeedKmh - v.speedKmh) * Math.min(1, dt * 2.5);
      }

      // Interpolasi lateral halus
      v.laneOffset += (v.targetLaneOffset - v.laneOffset) * Math.min(1, dt * 4.5);

      // Deteksi tabrakan / serempet lan nyisi (near-miss)
      const longHit = Math.abs(dz) < v.length * 0.62;
      const latHit = dxLane < 0.42;

      if (longHit && latHit && v.reactionCooldown === 0) {
        const eventType = player.braking && dz > 0 ? 'brake_check' : 'sideswipe';
        const res = evaluateNpcReaction({
          currentAnger: v.anger,
          eventType,
          hornCooldown,
          personalityKey: v.personalityKey,
        });
        this._applyReaction(v, res, events, eventType);
        v.distance += dz >= 0 ? 4.5 : -4.5;
      } else if (!v.nearMissAwarded && dz < -v.length * 0.4 && dxLane >= 0.42 && dxLane < 0.92) {
        v.nearMissAwarded = true;
        const isClose = dxLane < 0.62;
        const res = evaluateNpcReaction({
          currentAnger: v.anger,
          eventType: isClose ? 'near_miss_close' : 'near_miss_safe',
          hornCooldown,
          personalityKey: v.personalityKey,
        });
        this._applyReaction(v, res, events, isClose ? 'near_miss_close' : 'near_miss_safe');
      }
    }

    return events;
  }

  _applyReaction(v, res, events, type) {
    v.anger = res.anger;
    v.isAngry = res.isAngry;
    v.behavior = res.behavior;
    v.reactionCooldown = 1.4;
    v.highBeamTimer = res.highBeamFlash ? 1.8 : 0;
    v.lastLine = res.line;
    v.lastSpeaker = res.speaker;

    events.push({
      type,
      npcId: v.id,
      speaker: res.speaker,
      line: res.line,
      anger: res.anger,
      isAngry: res.isAngry,
      scoreDelta: res.scoreDelta,
      distance: v.distance,
    });
  }

  /**
   * Ambil snapshot posisi 3D kanggo di-render ing Three.js.
   */
  getRenderables() {
    return this.vehicles.map((v) => {
      const world = roadToWorld(v.distance, v.laneOffset);
      return {
        ...v,
        world,
        roadConfig: ROAD_CONFIG,
      };
    });
  }
}
