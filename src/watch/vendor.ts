/** The food-vendor job: serve the orders from the tray before customers lose patience. */

export type Item = 'burger' | 'fries' | 'drink' | 'popcorn';
export const ITEMS: ReadonlyArray<Item> = ['burger', 'fries', 'drink', 'popcorn'];
export const SHIFT_SECONDS = 60;
const MAX_ORDERS = 3;

export interface Order {
  id: number;
  wants: Item[];
  patience: number;
  maxPatience: number;
}

export class VendorShift {
  time = SHIFT_SECONDS;
  earned = 0;
  served = 0;
  mistakes = 0;
  missed = 0;
  orders: Order[] = [];
  tray: Item[] = [];
  private nextId = 1;
  private spawn = 0.5;
  private state: number;

  constructor(seed = 1) {
    this.state = seed >>> 0 || 1;
  }

  private rnd(): number {
    // xorshift32
    let x = this.state;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.state = x;
    return x / 4294967296;
  }

  get done(): boolean {
    return this.time <= 0;
  }

  tick(dt: number): void {
    if (this.done) return;
    this.time = Math.max(0, this.time - dt);
    for (const o of this.orders) o.patience -= dt;
    const gone = this.orders.filter((o) => o.patience <= 0);
    this.missed += gone.length;
    this.orders = this.orders.filter((o) => o.patience > 0);
    this.spawn -= dt;
    if (this.spawn <= 0 && this.orders.length < MAX_ORDERS && this.time > 4) {
      const n = 1 + Math.floor(this.rnd() * 3);
      const wants: Item[] = [];
      for (let i = 0; i < n; i++) wants.push(ITEMS[Math.floor(this.rnd() * ITEMS.length)]);
      const patience = 9 + n * 4;
      this.orders.push({ id: this.nextId++, wants, patience, maxPatience: patience });
      this.spawn = 2 + this.rnd() * 3;
    }
  }

  add(item: Item): void {
    if (!this.done && this.tray.length < 6) this.tray.push(item);
  }

  clearTray(): void {
    this.tray = [];
  }

  /** Hand the tray to the customer who has waited longest. Returns the pay for this order (0 if it was wrong). */
  serve(): number {
    if (this.done || this.orders.length === 0 || this.tray.length === 0) return 0;
    const order = this.orders[0];
    const a = [...order.wants].sort().join();
    const b = [...this.tray].sort().join();
    this.tray = [];
    if (a !== b) {
      this.mistakes++;
      return 0;
    }
    const pay = 8 + order.wants.length * 4 + Math.round(6 * Math.max(0, order.patience / order.maxPatience));
    this.orders.shift();
    this.earned += pay;
    this.served++;
    return pay;
  }
}
