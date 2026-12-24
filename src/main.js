// src/main.js
// Engine Three.js utama: rute Simpang Lima -> Tembalang, NPC nesu, lan multiplayer

import * as THREE from 'https://esm.sh/three@0.169.0';
import { ROAD_CONFIG, sampleRoad, roadToWorld, getGradeSpeedFactor } from './road.js';
import { TrafficManager } from './npc.js';
import { MultiplayerClient } from './net.js';

export class TembalangGame {
  constructor({ canvas, hud = {}, wsUrl = '', room = 'semarang-tembalang-1', nickname = 'Pembalap H' }) {
    this.canvas = canvas;
    this.hud = hud;

    // State pemain
    this.player = {
      distance: 0,
      laneOffset: 0,
      targetLaneOffset: 0,
      speedKmh: 36,
      braking: false,
      anger: 0,
      score: 0,
      combo: 1,
      comboTimer: 0,
      hornCooldown: 0,
      shake: 0,
    };

    // Input state (keyboard + touch)
    this.input = {
      left: false,
      right: false,
      brake: false,
      hornPressed: false,
    };

    // Scene & Renderer (DPR cap ben enteng ing HP)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1f2937);
    this.scene.fog = new THREE.FogExp2(0x283244, 0.0085);

    this.camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.3, 420);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this._updateSize();

    this._setupLights();
    this._buildRoadMesh();
    this._buildPlayerBulldozer();

    // Traffic & Multiplayer
    this.traffic = new TrafficManager({ count: 28, spanAhead: 260, spanBehind: 45 });
    this.npcMeshes = [];
    this._buildNpcPoolMeshes();

    this.peerMeshes = new Map(); // clientId -> THREE.Group
    this.net = new MultiplayerClient({
      url: wsUrl,
      room,
      nickname,
      onStatusChange: (status) => this.hud.onNetStatus?.(status),
      onChatEvent: (evt) => this.hud.onCallout?.(evt),
    });
    if (wsUrl) this.net.connect();

    // Web Audio (klakson sintetis)
    this.audioCtx = null;

    this._bindEvents();
    this._lastTime = performance.now();
    this._rafId = null;
    this._loop = this._loop.bind(this);
    this.start();
  }

  _updateSize() {
    const parent = this.canvas.parentElement;
    const width = parent ? parent.clientWidth : window.innerWidth;
    const height = parent ? parent.clientHeight : window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = Math.max(0.5, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 1.05);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xfde68a, 1.15);
    dir.position.set(45, 90, 30);
    this.scene.add(dir);
  }

  _buildRoadMesh() {
    // Segmen jalan 3D nganggo elevasi lan belokan Tembalang
    const segments = 320;
    const roadWidth = ROAD_CONFIG.laneCount * ROAD_CONFIG.laneWidth + ROAD_CONFIG.shoulderWidth * 2;
    const positions = [];
    const colors = [];
    const indices = [];

    const cRoad = new THREE.Color(0x27303f);
    const cShoulder = new THREE.Color(0x475569);

    for (let i = 0; i <= segments; i++) {
      const dist = (i / segments) * ROAD_CONFIG.totalLength;
      const road = sampleRoad(dist);
      const cosY = Math.cos(road.yaw);
      const sinY = Math.sin(road.yaw);

      const halfW = roadWidth * 0.5;
      const lx = road.centerX - halfW * cosY;
      const lz = dist + halfW * sinY;
      const rx = road.centerX + halfW * cosY;
      const rz = dist - halfW * sinY;

      positions.push(lx, road.elevationY, lz);
      positions.push(rx, road.elevationY, rz);

      colors.push(cShoulder.r, cShoulder.g, cShoulder.b);
      colors.push(cRoad.r, cRoad.g, cRoad.b);

      if (i < segments) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72, // semi-basah ben pantulan lampu alus
      metalness: 0.12,
    });

    this.roadMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.roadMesh);
  }

  _buildPlayerBulldozer() {
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, metalness: 0.25 });
    const trackMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

    // Badan buldoser
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.45, 4.6), bodyMat);
    hull.position.y = 1.1;
    group.add(hull);

    // Rantai kiri & kanan
    for (const side of [-1.25, 1.25]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 4.9), trackMat);
      track.position.set(side, 0.55, 0);
      group.add(track);
    }

    // Blade ngarep ("MACET? MINGGIR!" vibe)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.1, 0.35), bodyMat);
    blade.position.set(0, 0.75, 2.55);
    group.add(blade);

    // Lampu rem belakang
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    for (const side of [-0.85, 0.85]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.22, 0.12), tailMat);
      lamp.position.set(side, 1.25, -2.33);
      group.add(lamp);
    }

    this.playerMesh = group;
    this.scene.add(group);
  }

  _buildNpcPoolMeshes() {
    for (const v of this.traffic.vehicles) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: v.color, roughness: 0.5, metalness: 0.2 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(v.width, 1.45, v.length), mat);
      body.position.y = 0.85;
      group.add(body);

      // Indikator nesu / lampu jauh ing ndhuwur atap
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.3), beaconMat);
      beacon.position.set(0, 1.7, 0);
      beacon.visible = false;
      group.add(beacon);

      this.scene.add(group);
      this.npcMeshes.push({ id: v.id, group, beacon, mat });
    }
  }

  _syncPeerMeshes(peers) {
    const activeIds = new Set(peers.map((p) => p.id));

    for (const [id, mesh] of this.peerMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.peerMeshes.delete(id);
      }
    }

    for (const p of peers) {
      let mesh = this.peerMeshes.get(p.id);
      if (!mesh) {
        mesh = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
          color: 0x34d399,
          transparent: true,
          opacity: 0.82,
          roughness: 0.4,
        });
        const hull = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.4, 4.3), mat);
        hull.position.y = 0.8;
        mesh.add(hull);
        this.scene.add(mesh);
        this.peerMeshes.set(p.id, mesh);
      }

      const world = roadToWorld(p.distance, p.laneOffset);
      mesh.position.set(world.x, world.y, world.z);
      mesh.rotation.set(world.pitch, world.yaw, world.bankRoll);
    }
  }

  triggerHorn() {
    this.input.hornPressed = true;
    this._playHornSound();
  }

  _playHornSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!this.audioCtx) this.audioCtx = new AudioCtx();
      const now = this.audioCtx.currentTime;
      const osc1 = this.audioCtx.createOscillator();
      const osc2 = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(340, now);
      osc2.frequency.setValueAtTime(425, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.audioCtx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.3);
      osc2.stop(now + 0.3);
    } catch {
      // Abaikan nek browser blokir audio sadurunge interaksi
    }
  }

  setTouchInput(key, value) {
    if (key === 'horn' && value) {
      this.triggerHorn();
      return;
    }
    if (key in this.input) this.input[key] = Boolean(value);
  }

  _bindEvents() {
    this._onResize = () => this._updateSize();
    this._onKeyDown = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') this.input.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd') this.input.right = true;
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === ' ') this.input.brake = true;
      if (e.key === 'h' || e.key === 'H') this.triggerHorn();
    };
    this._onKeyUp = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') this.input.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd') this.input.right = false;
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === ' ') this.input.brake = false;
    };

    window.addEventListener('resize', this._onResize);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  start() {
    if (this._rafId) return;
    this._lastTime = performance.now();
    this._rafId = requestAnimationFrame(this._loop);
  }

  destroy() {
    cancelAnimationFrame(this._rafId);
    this._rafId = null;
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.net.disconnect();
    this.renderer.dispose();
  }

  _loop(now) {
    this._rafId = requestAnimationFrame(this._loop);
    const dt = Math.min((now - this._lastTime) / 1000, 0.05);
    this._lastTime = now;

    this._update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _update(dt) {
    const p = this.player;
    p.hornCooldown = Math.max(0, p.hornCooldown - dt);
    p.shake = Math.max(0, p.shake - dt * 2.8);

    if (p.comboTimer > 0) {
      p.comboTimer -= dt;
      if (p.comboTimer <= 0) p.combo = 1;
    }

    const roadNow = sampleRoad(p.distance);
    const gradeFactor = getGradeSpeedFactor(roadNow.grade);
    const targetSpeed = (this.input.brake ? 16 : 64) * gradeFactor;
    p.braking = this.input.brake;
    p.speedKmh += (targetSpeed - p.speedKmh) * Math.min(1, dt * 3.8);

    const steer = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    p.laneOffset = Math.max(-1.35, Math.min(1.35, p.laneOffset + steer * dt * 1.45));

    const speedMps = (p.speedKmh * 1000) / 3600;
    p.distance = (p.distance + speedMps * dt) % ROAD_CONFIG.totalLength;

    // Update NPC & reaksi boso Semarangan
    const events = this.traffic.update({
      dt,
      player: p,
      hornPressed: this.input.hornPressed,
      hornCooldown: p.hornCooldown,
    });

    if (this.input.hornPressed) {
      p.hornCooldown = 1.5;
      this.input.hornPressed = false;
    }

    for (const evt of events) {
      if (evt.scoreDelta > 0) {
        p.combo = Math.min(8, p.combo + 1);
        p.comboTimer = 4.5;
        p.score += evt.scoreDelta * p.combo;
      } else {
        p.combo = 1;
        p.score = Math.max(0, p.score + evt.scoreDelta);
        p.shake = Math.min(1, p.shake + 0.65);
      }
      p.anger = Math.max(p.anger * 0.5, evt.anger);
      this.hud.onCallout?.(evt);
      if (evt.isAngry) this.net.sendShout(evt.line, evt.anger);
    }

    // Sinkronisasi mesh pemain
    const pWorld = roadToWorld(p.distance, p.laneOffset);
    this.playerMesh.position.set(pWorld.x, pWorld.y, pWorld.z);
    this.playerMesh.rotation.set(pWorld.pitch, pWorld.yaw, pWorld.bankRoll);

    // Sinkronisasi mesh NPC
    const renderables = this.traffic.getRenderables();
    for (let i = 0; i < renderables.length; i++) {
      const r = renderables[i];
      const item = this.npcMeshes[i];
      if (!item) continue;
      item.group.position.set(r.world.x, r.world.y, r.world.z);
      item.group.rotation.set(r.world.pitch, r.world.yaw, r.world.bankRoll);
      item.beacon.visible = r.highBeamTimer > 0;
      item.beacon.material.color.setHex(r.isAngry ? 0xef4444 : 0xfbbf24);
    }

    // Multiplayer peers
    this.net.sendState({
      distance: p.distance,
      laneOffset: p.laneOffset,
      speedKmh: p.speedKmh,
      anger: p.anger,
    });
    this.net.pruneStale();
    this._syncPeerMeshes(this.net.getPeers());

    // Chase camera high-angle + shake
    const camBack = 11.5;
    const camHeight = 6.2;
    const shakeX = (Math.random() - 0.5) * p.shake * 0.45;
    const shakeY = (Math.random() - 0.5) * p.shake * 0.35;

    const camX = pWorld.x - Math.sin(pWorld.yaw) * camBack + shakeX;
    const camZ = pWorld.z - Math.cos(pWorld.yaw) * camBack;
    const camY = pWorld.y + camHeight + shakeY;

    this.camera.position.lerp(new THREE.Vector3(camX, camY, camZ), Math.min(1, dt * 8));
    this.camera.lookAt(
      pWorld.x + Math.sin(pWorld.yaw) * 14,
      pWorld.y + roadNow.grade * 12 + 1.4,
      pWorld.z + Math.cos(pWorld.yaw) * 14
    );

    // Kirim update HUD
    this.hud.onStats?.({
      distance: Math.round(p.distance),
      checkpoint: roadNow.checkpoint.name,
      gradePct: Math.round(roadNow.grade * 100),
      speedKmh: Math.round(p.speedKmh),
      score: Math.round(p.score),
      combo: p.combo,
      anger: Math.round(p.anger),
      peersCount: this.net.getPeers().length,
    });
  }
}
