// src/net.js
// Klien WebSocket realtime multiplayer (opsional, aman nek offline)

export class MultiplayerClient {
  constructor({
    url = '',
    room = 'semarang-tembalang-1',
    nickname = 'Pembalap H',
    onPeersChange = () => {},
    onStatusChange = () => {},
    onChatEvent = () => {},
  } = {}) {
    this.url = url;
    this.room = room;
    this.nickname = nickname;
    this.onPeersChange = onPeersChange;
    this.onStatusChange = onStatusChange;
    this.onChatEvent = onChatEvent;

    this.socket = null;
    this.clientId = `p_${Math.random().toString(36).slice(2, 8)}`;
    this.peers = new Map(); // id -> { id, nickname, distance, laneOffset, speedKmh, anger, lastSeen }
    this.connected = false;
    this._reconnectTimer = null;
    this._reconnectAttempt = 0;
    this._manualClose = false;
    this._lastSendTime = 0;
  }

  connect(customUrl) {
    if (typeof customUrl === 'string') this.url = customUrl.trim();
    this._manualClose = false;
    clearTimeout(this._reconnectTimer);

    if (!this.url) {
      this.connected = false;
      this.onStatusChange('offline');
      return;
    }

    try {
      this.onStatusChange('connecting');
      this.socket = new WebSocket(this.url);
    } catch {
      this.onStatusChange('error');
      this._scheduleReconnect();
      return;
    }

    this.socket.addEventListener('open', () => {
      this.connected = true;
      this._reconnectAttempt = 0;
      this.onStatusChange('connected');
      this._sendRaw({
        type: 'join',
        room: this.room,
        clientId: this.clientId,
        nickname: this.nickname,
      });
    });

    this.socket.addEventListener('message', (event) => {
      this._handleMessage(event.data);
    });

    this.socket.addEventListener('close', () => {
      this.connected = false;
      this.onStatusChange('disconnected');
      if (!this._manualClose) this._scheduleReconnect();
    });

    this.socket.addEventListener('error', () => {
      this.connected = false;
      this.onStatusChange('error');
    });
  }

  disconnect() {
    this._manualClose = true;
    clearTimeout(this._reconnectTimer);
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.peers.clear();
    this.connected = false;
    this.onPeersChange(this.getPeers());
    this.onStatusChange('offline');
  }

  _scheduleReconnect() {
    const delay = Math.min(12000, 1000 * Math.pow(1.6, this._reconnectAttempt++));
    this._reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  _sendRaw(payload) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify(payload));
  }

  /**
   * Kirim state pemain nganggo throttle (~15 Hz) ben irit bandwidth.
   */
  sendState(state, minIntervalMs = 66) {
    if (!this.connected) return;
    const now = performance.now();
    if (now - this._lastSendTime < minIntervalMs) return;
    this._lastSendTime = now;

    this._sendRaw({
      type: 'state',
      room: this.room,
      clientId: this.clientId,
      nickname: this.nickname,
      distance: Number(state.distance.toFixed(1)),
      laneOffset: Number(state.laneOffset.toFixed(3)),
      speedKmh: Number(state.speedKmh.toFixed(1)),
      anger: Number((state.anger || 0).toFixed(1)),
      ts: Date.now(),
    });
  }

  sendShout(line, anger = 0) {
    if (!this.connected) return;
    this._sendRaw({
      type: 'shout',
      room: this.room,
      clientId: this.clientId,
      nickname: this.nickname,
      line,
      anger,
    });
  }

  _handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || msg.clientId === this.clientId) return;

    if (msg.type === 'snapshot' && Array.isArray(msg.peers)) {
      this.peers.clear();
      for (const p of msg.peers) {
        if (p.clientId && p.clientId !== this.clientId) {
          this.peers.set(p.clientId, { ...p, lastSeen: performance.now() });
        }
      }
      this.onPeersChange(this.getPeers());
      return;
    }

    if (msg.type === 'state' && msg.clientId) {
      this.peers.set(msg.clientId, {
        id: msg.clientId,
        nickname: msg.nickname || 'Pembalap H',
        distance: Number(msg.distance) || 0,
        laneOffset: Number(msg.laneOffset) || 0,
        speedKmh: Number(msg.speedKmh) || 0,
        anger: Number(msg.anger) || 0,
        lastSeen: performance.now(),
      });
      this.onPeersChange(this.getPeers());
      return;
    }

    if (msg.type === 'leave' && msg.clientId) {
      this.peers.delete(msg.clientId);
      this.onPeersChange(this.getPeers());
      return;
    }

    if (msg.type === 'shout') {
      this.onChatEvent({
        speaker: msg.nickname || 'Pembalap H',
        line: msg.line || 'Gas terus!',
        anger: msg.anger || 0,
      });
    }
  }

  /**
   * Bersihke peer sing wis suwe ora kirim paket (timeout 6 detik).
   */
  pruneStale(timeoutMs = 6000) {
    const now = performance.now();
    let changed = false;
    for (const [id, peer] of this.peers.entries()) {
      if (now - (peer.lastSeen || now) > timeoutMs) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) this.onPeersChange(this.getPeers());
  }

  getPeers() {
    return Array.from(this.peers.values());
  }
}
