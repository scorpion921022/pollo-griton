export type RoomMode = 'race' | 'endless';

export interface PlayerInfo {
  id: string;
  name: string;
  color: string;
  char?: string;
  ready?: boolean;
}

export interface RoomInfo {
  code: string;
  hostId: string;
  mode: RoomMode;
  level: number;
  seed: number;
  state: 'lobby' | 'countdown' | 'playing' | 'results';
  players: PlayerInfo[];
}

export interface RoomSummary {
  code: string;
  mode: RoomMode;
  level: number;
  players: number;
  state: RoomInfo['state'];
  host: string;
}

export interface PeerState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number; // grounded 0/1
  v: number; // voice
  d: number; // dead 0/1
  f: number; // finished 0/1
  t: number; // sender time ms
}

export interface ResultRow {
  id: string;
  name: string;
  color: string;
  finished: boolean;
  time: number | null;
  distance: number;
  eggs: number;
}

type Handler = (msg: any) => void;

export class Net {
  private ws: WebSocket | null = null;
  private readonly handlers = new Map<string, Set<Handler>>();
  id = '';
  connected = false;
  private queue: string[] = [];

  connect(): Promise<void> {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('timeout')), 6000);
      ws.onopen = () => {
        clearTimeout(timer);
        this.connected = true;
        for (const m of this.queue) ws.send(m);
        this.queue = [];
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('No se pudo conectar con el servidor'));
      };
      ws.onclose = () => {
        this.connected = false;
        this.emit('disconnect', {});
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(ev.data as string);
        } catch {
          return;
        }
        if (msg.type === 'welcome') this.id = msg.id;
        this.emit(msg.type, msg);
      };
    });
  }

  send(type: string, data: Record<string, unknown> = {}): void {
    const payload = JSON.stringify({ type, ...data });
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(payload);
    else this.queue.push(payload);
  }

  on(type: string, h: Handler): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(h);
    return () => set!.delete(h);
  }

  private emit(type: string, msg: unknown): void {
    this.handlers.get(type)?.forEach((h) => h(msg));
  }
}
