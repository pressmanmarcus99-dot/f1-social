import type { ServerMsg } from './protocol';

/** Thin WebSocket wrapper: JSON messages in and out, one close callback. */
export class NetClient<In = ServerMsg> {
  private ws: WebSocket | null = null;
  onMessage: (m: In) => void = () => {};
  onClose: () => void = () => {};

  /** Default server: the page's own host (the dev server also runs the relay at /ws). */
  static defaultUrl(loc: Pick<Location, 'protocol' | 'host'> = window.location, path = '/ws'): string {
    return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}${path}`;
  }

  connect(url = NetClient.defaultUrl()): Promise<void> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      this.ws = ws;
      let opened = false;
      ws.onopen = () => {
        opened = true;
        resolve();
      };
      ws.onerror = () => {
        if (!opened) reject(new Error('Could not reach the game server'));
      };
      ws.onmessage = (e) => {
        try {
          this.onMessage(JSON.parse(String(e.data)) as In);
        } catch {
          /* ignore malformed */
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        if (opened) this.onClose();
      };
    });
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg: object): void {
    if (this.connected) this.ws!.send(JSON.stringify(msg));
  }

  close(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
