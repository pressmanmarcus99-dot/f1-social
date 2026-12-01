import { CELL, FOODS, FURNITURE, PROPERTY_TYPES, SELL_BACK, furnitureDef, propertyType, tvTier, type FurnitureKind, type FurnitureDef } from '../watch/catalog';
import { FLOORS, LAND_PRICE, ROOM_KINDS, WALL_COLORS, addRoom, allEdges, cycleEdge, demolishRoom, divideRoom, edgeKind, expandPlot, paintRoom, roomAt, roomCost, roomRectOk, MAX_PLOT, type FloorStyle, type RoomKind } from '../watch/plan';
import { appeal, collectBnb, listProperty, suggestedRate, unlistProperty } from '../watch/bnb';
import { canPlace, footprint, type Placed } from '../watch/layout';
import { MIN_STAKE } from '../watch/odds';
import type { ChannelView, WorldClient } from '../net/worldClient';
import { ITEMS, SHIFT_SECONDS, type Item, type VendorShift } from '../watch/vendor';
import type { Wallet } from '../watch/save';
import type { CommentaryLine } from '../watch/commentary';
import type { Race, Racer } from '../game/race';
import { formatTime } from './raceHud';
import { PHONE_CSS, PhoneUi } from './phone';

const CSS = PHONE_CSS + `
#w-tags{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2}
.w-tag{position:absolute;left:0;top:0;padding:2px 8px;border-radius:10px;background:rgba(10,12,16,.72);color:#fff;font:600 12px system-ui;white-space:nowrap;text-shadow:0 1px 2px #000}
#watch{position:fixed;inset:0;pointer-events:none;font-family:system-ui,sans-serif;color:#fff;z-index:20}
#watch.hidden,#watch .hidden{display:none!important}
#watch *{box-sizing:border-box}
#watch .panel{pointer-events:auto;background:rgba(14,16,22,.94);border:1px solid #333a48;border-radius:12px;padding:16px 18px}
#watch button{font:inherit;cursor:pointer;border:0;border-radius:7px;padding:7px 12px;background:#e8e8ee;color:#111;font-weight:700}
#watch button:hover{background:#fff}
#watch button:disabled{opacity:.45;cursor:default}
#watch button.go{background:#ffb000}
#watch button.warn{background:#ff6b5e}
#watch select{font:inherit;padding:6px 8px;border-radius:6px;border:1px solid #444;background:#1b1e27;color:#fff;max-width:100%;margin:4px 0}
#watch input{font:inherit;padding:6px 8px;border-radius:6px;border:1px solid #444;background:#1b1e27;color:#fff}
#watch h2{margin:0 0 8px;font-size:20px;letter-spacing:.04em}
#watch .muted{color:#9aa3b5;font-size:13px}
#watch .center{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
#w-hud{position:absolute;left:12px;top:12px;display:flex;flex-direction:column;gap:6px}
#w-hud .chip{background:rgba(10,12,18,.75);padding:6px 12px;border-radius:8px;font-weight:700}
#w-hud .money{color:#7dff9b;font-size:20px}
#w-prompt{position:absolute;left:50%;bottom:90px;transform:translateX(-50%);background:rgba(10,12,18,.85);padding:8px 16px;border-radius:8px;font-weight:700}
#w-toast{position:absolute;left:50%;top:60px;transform:translateX(-50%);background:rgba(255,176,0,.95);color:#111;padding:8px 18px;border-radius:8px;font-weight:800;opacity:0;transition:opacity .25s}
#w-toast.on{opacity:1}
#w-race{position:absolute;right:12px;top:12px;background:rgba(10,12,18,.78);padding:8px 12px;border-radius:8px;min-width:210px;font-size:14px}
#w-help{position:absolute;left:12px;bottom:12px;background:rgba(10,12,18,.7);padding:6px 12px;border-radius:8px;font-size:12px;color:#c9d0de}
.bet-table{width:100%;border-collapse:collapse;margin-top:8px;font-size:14px}
.bet-table td,.bet-table th{padding:4px 6px;text-align:left}
.bet-table tr:nth-child(even){background:rgba(255,255,255,.05)}
.bet-table .odds{font-weight:800;color:#ffb000;font-variant-numeric:tabular-nums;min-width:56px}
.bet-table .out{opacity:.4;text-decoration:line-through}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;align-items:center}
.chips button.sel{background:#ffb000}
.mybets{margin-top:10px;font-size:13px}
.won{color:#7dff9b}.lost{color:#ff8a80}
#w-bet{width:min(560px,94vw);max-height:90vh;overflow:auto}
#w-food{width:min(380px,94vw)}
#w-vendor{width:min(560px,94vw)}
.order{background:#1d2130;border-radius:8px;padding:8px;margin:6px 0}
.bar{height:6px;border-radius:3px;background:#2a2f3f;margin-top:4px;overflow:hidden}.bar>i{display:block;height:100%;background:#7dff9b}
#w-editor{position:absolute;inset:0;background:#10131a;pointer-events:auto;display:flex}
#w-editor canvas{flex:1;min-width:0;cursor:crosshair}
#w-side{width:330px;background:#171b25;padding:12px;overflow:auto;border-left:1px solid #2a3040}
#w-side .tabs{display:flex;gap:6px;margin-bottom:8px}
#w-side .tabs button.sel{background:#ffb000}
#w-side .row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #262c3a;font-size:14px}
#w-tv{position:absolute;inset:0;pointer-events:none}
#w-tv .crt{position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.22) 0 1px,transparent 1px 3px);box-shadow:inset 0 0 160px rgba(0,0,0,.7);mix-blend-mode:multiply}
#w-tv .bug{position:absolute;left:18px;top:14px;background:rgba(10,12,22,.82);padding:6px 12px;border-left:4px solid #ffb000;font-weight:800;letter-spacing:.04em}
#w-tv .chan{position:absolute;right:18px;top:14px;background:rgba(10,12,22,.82);padding:6px 12px;font-weight:800}
#w-tv .tower{position:absolute;left:18px;top:62px;background:rgba(10,12,22,.82);font-size:13px;font-variant-numeric:tabular-nums;min-width:200px}
#w-tv .tower div{display:flex;gap:8px;padding:2px 8px}
#w-tv .tower b{color:#ffb000;width:20px}
#w-tv .caption{position:absolute;left:50%;bottom:34px;transform:translateX(-50%);width:min(780px,92vw);background:rgba(10,12,22,.88);border-left:5px solid #ffb000;padding:8px 14px;font-size:17px;min-height:50px}
#w-tv .caption small{display:block;color:#ffb000;font-weight:800;letter-spacing:.06em;font-size:12px}
#w-tv .tele{position:absolute;right:18px;bottom:110px;background:rgba(10,12,22,.82);padding:8px 12px;font-variant-numeric:tabular-nums;min-width:190px}
#w-tv .wall{position:absolute;inset:60px 80px 120px;background:rgba(6,8,16,.9);padding:14px;font-variant-numeric:tabular-nums;overflow:hidden}
#w-tv .wall table{width:100%;border-collapse:collapse;font-size:15px}#w-tv .wall td,#w-tv .wall th{padding:3px 8px;text-align:left}
#w-tv .hint{position:absolute;left:18px;bottom:6px;font-size:12px;color:#d0d6e4;text-shadow:0 1px 2px #000}
#w-tv .static{position:absolute;inset:0;background:repeating-radial-gradient(#888 0 2px,#222 2px 4px);opacity:0}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
const money = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;

// ============================================================================ betting panel
export class BettingPanel {
  readonly root = el('div');
  private status = el('div', 'muted');
  private select = el('select');
  private table = el('table', 'bet-table');
  private mine = el('div', 'mybets');
  private msg = el('div', 'muted');
  private rows = new Map<number, { tr: HTMLTableRowElement; pos: HTMLElement; odds: HTMLElement; btn: HTMLButtonElement; name: HTMLElement }>();
  private key = '';
  private optionsKey = '';
  stake = 25;
  private stakeInput = el('input');
  private chips: HTMLButtonElement[] = [];
  onBet: (runnerId: number, stake: number) => string | null = () => null;
  onChannel: (id: string) => void = () => {};

  constructor(title = 'BETTING  ·  who wins this race?') {
    const h = el('h2', '', title);
    this.select.className = 'chan-select';
    this.select.addEventListener('change', () => this.onChannel(this.select.value));
    this.root.append(h, this.select, this.status);
    const chips = el('div', 'chips');
    for (const v of [10, 25, 50, 100, 250]) {
      const b = el('button', '', `$${v}`);
      b.addEventListener('click', () => this.setStake(v));
      this.chips.push(b);
      chips.append(b);
    }
    this.stakeInput.type = 'number';
    this.stakeInput.min = String(MIN_STAKE);
    this.stakeInput.style.width = '80px';
    this.stakeInput.addEventListener('input', () => {
      this.stake = Math.max(0, Math.floor(Number(this.stakeInput.value) || 0));
      this.markChips();
    });
    this.stakeInput.addEventListener('keydown', (e) => e.stopPropagation());
    chips.append(this.stakeInput);
    this.root.append(chips, this.table, this.msg, this.mine);
    this.setStake(25);
  }

  private setStake(v: number): void {
    this.stake = v;
    this.stakeInput.value = String(v);
    this.markChips();
  }
  private markChips(): void {
    this.chips.forEach((b, i) => b.classList.toggle('sel', this.stake === [10, 25, 50, 100, 250][i]));
  }

  /** Refresh from the channel's view. Rows are created once per race and updated in place, so clicks are never lost. */
  update(view: ChannelView | null, wallet: Wallet, channels: ReadonlyArray<ChannelView>, selected: string): void {
    const optionsKey = channels.map((c) => c.meta.id + c.meta.title).join('|');
    if (optionsKey !== this.optionsKey) {
      this.optionsKey = optionsKey;
      this.select.replaceChildren(...channels.map((c) => Object.assign(el('option', '', c.meta.title), { value: c.meta.id })));
    }
    if (this.select.value !== selected && document.activeElement !== this.select) this.select.value = selected;
    if (!view?.mirror) {
      this.status.textContent = 'Waiting for the race feed…';
      return;
    }
    const race = view.mirror;
    const key = `${view.meta.id}:${view.meta.rn}`;
    if (key !== this.key) {
      this.key = key;
      this.rows.clear();
      this.table.replaceChildren();
      const head = el('tr');
      for (const t of ['P', 'Driver', 'Odds', '']) head.append(el('th', '', t));
      this.table.append(head);
      for (const r of race.racers) {
        const tr = el('tr');
        const pos = el('td');
        const name = el('td', '', view.meta.humans.includes(r.id) ? `${r.name} ★` : r.name);
        const odds = el('td', 'odds');
        const bt = el('td');
        const btn = el('button', 'go', 'Bet');
        btn.addEventListener('click', () => {
          const err = this.onBet(r.id, this.stake);
          this.msg.textContent = err ?? `Bet sent on ${r.name}.`;
        });
        bt.append(btn);
        tr.append(pos, name, odds, bt);
        this.table.append(tr);
        this.rows.set(r.id, { tr, pos, odds, btn, name });
      }
      this.msg.textContent = '';
    }
    race.standings().forEach((r, i) => {
      const row = this.rows.get(r.id);
      if (!row) return;
      const o = view.oddsFor(r.id);
      row.pos.textContent = String(i + 1);
      row.odds.textContent = o > 0 ? o.toFixed(2) : 'OUT';
      row.tr.classList.toggle('out', o <= 0);
      row.btn.disabled = !view.open || o <= 0 || wallet.money < Math.max(MIN_STAKE, this.stake);
      this.table.append(row.tr); // keeps rows in running order
    });
    const winner = race.standings().find((r) => r.finished)?.name ?? '';
    this.status.textContent = view.ph === 2
      ? `Result: ${view.settled?.winner || winner || 'no result'}${view.settled?.winner === '' ? ' (cancelled)' : ''}. Next race soon.`
      : !view.open
        ? 'Betting closed (final lap).'
        : view.ph === 0
          ? `Betting open  ·  lights out in ${Math.ceil(view.gridLeft)} s  ·  odds update live`
          : 'Betting open until the leader starts the final lap  ·  odds update live';
    this.mine.replaceChildren();
    if (view.settled) {
      this.mine.append(el('div', 'muted', 'Your bets this race'));
      for (const b of view.settled.bets) this.mine.append(el('div', b.result === 'won' ? 'won' : 'lost', `${b.runner}: ${money(b.stake)} @ ${b.odds.toFixed(2)}  →  ${b.result === 'won' ? `WON ${money(b.payout)}` : b.result === 'void' ? 'refunded' : 'lost'}`));
    } else if (view.myBets.length) {
      this.mine.append(el('div', 'muted', 'Your bets this race'));
      for (const b of view.myBets) this.mine.append(el('div', '', `${b.runnerName}: ${money(b.stake)} @ ${b.odds.toFixed(2)}  →  wins ${money(b.stake * b.odds)}`));
    }
  }
}

// ============================================================================ the whole Watch UI
export interface TvViewModel {
  channelLabel: string;
  viewName: string;
  kind: 'main' | 'onboard' | 'heli' | 'pit' | 'timing' | 'telemetry';
  graphics: 'basic' | 'hd' | 'full';
  crt: boolean;
  tierName: string;
  focus: Racer;
  race: Race;
  circuit: string;
  line: CommentaryLine | null;
  voice: boolean;
}

export class WatchUi {
  readonly root = el('div');
  readonly betting = new BettingPanel();
  readonly phoneBetting = new BettingPanel('PHONE  ·  Bet slip');
  private styled = false;
  // Pieces
  private menu = el('div', 'panel center');
  private menuMoney = el('div', 'muted');
  private menuStatus = el('div', 'muted');
  private menuChannel = el('select');
  private menuKey = '';
  private hud = el('div');
  private hudMoney = el('div', 'chip money');
  private hudMood = el('div', 'chip');
  private hudMode = el('div', 'chip');
  private prompt = el('div', 'hidden');
  private toastEl = el('div');
  private toastTimer = 0;
  private raceBox = el('div');
  private help = el('div');
  private betBox = el('div', 'panel center hidden');
  private foodBox = el('div', 'panel center hidden');
  private foodList = el('div');
  private foodMsg = el('div', 'muted');
  private vendorBox = el('div', 'panel center hidden');
  private vendorBody = el('div');
  private phoneBox!: HTMLElement;
  readonly phone: PhoneUi;
  readonly tv = el('div', 'hidden');
  private tvBug = el('div', 'bug');
  private tvChan = el('div', 'chan');
  private tvTower = el('div', 'tower');
  private tvCaption = el('div', 'caption');
  private tvTele = el('div', 'tele');
  private tvWall = el('div', 'wall');
  private tvHint = el('div', 'hint');
  private tvCrt = el('div', 'crt');
  private tvStatic = el('div', 'static');
  private staticT = 0;
  // Editor
  private editor = el('div', 'hidden');
  private canvas = el('canvas');
  private side = el('div');
  private editorState = {
    tab: 'place' as 'place' | 'shop' | 'build' | 'walls' | 'style' | 'props',
    pending: null as FurnitureKind | null,
    selected: -1,
    hover: { x: 0, y: 0 },
    hoverM: { x: -1, y: -1 },
    buildMode: 'add' as 'add' | 'demolish' | 'divide',
    roomKind: 'bedroom' as RoomKind,
    divideAxis: 'x' as 'x' | 'y',
    drag: null as null | { x0: number; y0: number; x1: number; y1: number },
    selRoom: -1,
    rates: {} as Record<number, number>,
    rot: 0 as 0 | 1 | 2 | 3,
    msg: '',
  };
  wallet!: Wallet;
  // Callbacks (set by WatchMode)
  onLive: () => void = () => {};
  onHome: () => void = () => {};
  onBack: () => void = () => {};
  onChannelPick: (id: string) => void = () => {};
  onBuyFood: (id: string) => string = () => '';
  onVendorItem: (i: Item) => void = () => {};
  onVendorServe: () => void = () => {};
  onVendorClear: () => void = () => {};
  onVendorClose: () => void = () => {};
  onEditorChange: () => void = () => {};
  onEditorClose: () => void = () => {};
  onPhoneClose: () => void = () => {};
  onCloseModal: () => void = () => {};

  constructor(parent: HTMLElement = document.body) {
    if (!this.styled) {
      const style = document.createElement('style');
      style.textContent = CSS;
      document.head.append(style);
      this.styled = true;
    }
    this.root.id = 'watch';
    this.root.classList.add('hidden');
    parent.append(this.root);
    this.buildMenu();
    this.hud.id = 'w-hud';
    this.hud.append(this.hudMoney, this.hudMood, this.hudMode);
    this.prompt.id = 'w-prompt';
    this.toastEl.id = 'w-toast';
    this.raceBox.id = 'w-race';
    this.help.id = 'w-help';
    this.betBox.id = 'w-bet';
    this.betBox.append(this.betting.root);
    const close = el('button', '', 'Close (Esc)');
    close.style.marginTop = '10px';
    close.addEventListener('click', () => this.onCloseModal());
    this.betBox.append(close);
    this.foodBox.id = 'w-food';
    this.foodBox.append(el('h2', '', 'FOOD & DRINK'), this.foodList, this.foodMsg);
    const fclose = el('button', '', 'Close (Esc)');
    fclose.style.marginTop = '8px';
    fclose.addEventListener('click', () => this.onCloseModal());
    this.foodBox.append(fclose);
    this.vendorBox.id = 'w-vendor';
    this.vendorBox.append(this.vendorBody);
    this.phone = new PhoneUi(this.phoneBetting.root);
    this.phoneBox = this.phone.root;
    this.phone.onClose = () => this.onPhoneClose();
    this.tv.id = 'w-tv';
    this.tv.append(this.tvCrt, this.tvWall, this.tvBug, this.tvChan, this.tvTower, this.tvTele, this.tvCaption, this.tvHint, this.tvStatic);
    this.editor.id = 'w-editor';
    this.side.id = 'w-side';
    this.editor.append(this.canvas, this.side);
    this.root.append(this.menu, this.hud, this.prompt, this.toastEl, this.raceBox, this.help, this.betBox, this.foodBox, this.vendorBox, this.phoneBox, this.tv, this.editor);
    this.bindEditor();
    this.hud.classList.add('hidden');
    this.raceBox.classList.add('hidden');
    this.help.classList.add('hidden');
    this.menu.classList.add('hidden');
  }

  // ------------------------------------------------------------------ menu / hud
  private buildMenu(): void {
    this.menu.id = 'w-menu';
    this.menu.style.width = 'min(520px,94vw)';
    const h = el('h2', '', 'WATCH RACES');
    const blurb = el('div', 'muted', 'An endless race programme with bots only. Bet on who wins with live odds. Earn money by racing in a normal race (prize money) or working a food-vendor shift in the stands.');
    const home = el('button', 'go', 'HOME  ·  watch from your apartment');
    home.id = 'w-go-home';
    const live = el('button', 'go', 'LIVE  ·  go to the stands');
    live.id = 'w-go-live';
    const back = el('button', '', 'Back to lobby');
    back.id = 'w-back';
    for (const b of [home, live, back]) {
      b.style.display = 'block';
      b.style.width = '100%';
      b.style.margin = '10px 0 0';
      b.style.padding = '12px';
    }
    home.addEventListener('click', () => this.onHome());
    live.addEventListener('click', () => this.onLive());
    back.addEventListener('click', () => this.onBack());
    this.menuMoney.id = 'w-menu-money';
    this.menuStatus.id = 'w-menu-status';
    this.menuChannel.id = 'w-live-channel';
    this.menuChannel.addEventListener('change', () => this.onChannelPick(this.menuChannel.value));
    this.menu.append(h, blurb, this.menuMoney, this.menuStatus, el('div', 'muted', 'Race to attend in person (Live) and bet on:'), this.menuChannel, home, live, back);
  }

  showMenu(wallet: Wallet): void {
    this.wallet = wallet;
    this.root.classList.remove('hidden');
    this.menu.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.raceBox.classList.add('hidden');
    this.help.classList.add('hidden');
    this.menuMoney.textContent = `Balance ${money(wallet.money)}  ·  Home: ${wallet.residence.name}  ·  TV: ${wallet.tvTier < 0 ? 'none yet' : tvTier(wallet.tvTier).name}`;
  }

  /** Keep the menu's server status and channel list current. */
  refreshMenu(wallet: Wallet, world: WorldClient, selected: string): void {
    this.menuMoney.textContent = `Balance ${money(wallet.money)}  ·  Home: ${wallet.residence.name}  ·  TV: ${wallet.tvTier < 0 ? 'none yet' : tvTier(wallet.tvTier).name}`;
    this.menuStatus.textContent = world.status === 'online' ? `Connected to the shared world as ${world.you.name}` : world.status === 'local' ? 'No server reachable: running a private world on this device' : world.status === 'connecting' ? 'Connecting to the shared world…' : 'Offline';
    const list = world.list();
    const key = list.map((c) => c.meta.id + c.meta.title + c.meta.rn).join('|');
    if (key !== this.menuKey) {
      this.menuKey = key;
      this.menuChannel.replaceChildren(...list.map((c) => Object.assign(el('option', '', `${c.meta.title}  (${c.meta.circuitName})`), { value: c.meta.id })));
    }
    if (this.menuChannel.value !== selected && document.activeElement !== this.menuChannel) this.menuChannel.value = selected;
  }

  hideAll(): void {
    this.root.classList.add('hidden');
    for (const e of [this.menu, this.betBox, this.foodBox, this.vendorBox, this.phoneBox, this.tv, this.editor]) e.classList.add('hidden');
  }

  showHud(mode: string, helpText: string): void {
    this.root.classList.remove('hidden');
    this.menu.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.raceBox.classList.remove('hidden');
    this.help.classList.remove('hidden');
    this.hudMode.textContent = mode;
    this.help.textContent = helpText;
  }

  setPrompt(text: string): void {
    this.prompt.textContent = text;
    this.prompt.classList.toggle('hidden', !text);
  }

  toast(text: string, ms = 2200): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }

  updateHud(wallet: Wallet, view: ChannelView): void {
    this.hudMoney.textContent = money(wallet.money);
    this.hudMood.textContent = `Mood ${Math.round(wallet.data.mood)}%`;
    const r = view.mirror;
    const lead = r?.standings()[0];
    const laps = view.meta.laps;
    const phase = view.ph === 0 ? `On the grid · start in ${Math.ceil(view.gridLeft)} s` : view.ph === 1 ? `Lap ${Math.min(laps, (lead?.lapsDone ?? 0) + 1)}/${laps}` : `Winner: ${r?.standings().find((x) => x.finished)?.name ?? '-'}`;
    this.raceBox.replaceChildren(el('div', '', view.meta.title), el('div', 'muted', `${view.meta.circuitName} · race ${view.meta.rn}`), el('div', 'muted', phase), el('div', 'muted', view.open ? 'Betting open' : 'Betting closed'));
  }

  // ------------------------------------------------------------------ modals
  get modalOpen(): boolean {
    return [this.betBox, this.foodBox, this.vendorBox, this.phoneBox, this.editor].some((e) => !e.classList.contains('hidden')) || !this.tv.classList.contains('hidden');
  }
  showBetting(show: boolean): void {
    this.betBox.classList.toggle('hidden', !show);
  }
  get bettingOpen(): boolean {
    return !this.betBox.classList.contains('hidden');
  }
  private tagEls: HTMLElement[] = [];
  /** Name tags above other people, in screen pixels of the game canvas. */
  setTags(tags: ReadonlyArray<{ x: number; y: number; text: string }>): void {
    if (!this.tagLayer) {
      this.tagLayer = el('div');
      this.tagLayer.id = 'w-tags';
      this.root.append(this.tagLayer);
    }
    while (this.tagEls.length < tags.length) {
      const t = el('div', 'w-tag');
      this.tagLayer.append(t);
      this.tagEls.push(t);
    }
    this.tagEls.forEach((t, i) => {
      const tag = tags[i];
      t.style.display = tag ? 'block' : 'none';
      if (tag) {
        if (t.textContent !== tag.text) t.textContent = tag.text;
        t.style.transform = `translate(${Math.round(tag.x)}px,${Math.round(tag.y)}px) translate(-50%,-100%)`;
      }
    });
  }
  private tagLayer: HTMLElement | null = null;

  showPhone(show: boolean): void {
    if (show) this.phone.open('home');
    else this.phone.close();
  }
  get phoneOpen(): boolean {
    return this.phone.isOpen;
  }
  showFood(show: boolean, wallet: Wallet): void {
    this.foodBox.classList.toggle('hidden', !show);
    if (!show) return;
    this.foodMsg.textContent = '';
    this.renderFood(wallet);
  }
  get foodOpen(): boolean {
    return !this.foodBox.classList.contains('hidden');
  }
  renderFood(wallet: Wallet): void {
    this.foodList.replaceChildren();
    for (const f of FOODS) {
      const row = el('div', 'row');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:6px 0';
      row.append(el('span', '', `${f.name}  ${money(f.price)}`));
      const b = el('button', 'go', 'Buy');
      b.disabled = wallet.money < f.price;
      b.addEventListener('click', () => {
        this.foodMsg.textContent = this.onBuyFood(f.id);
        this.renderFood(wallet);
      });
      row.append(b);
      this.foodList.append(row);
    }
    this.foodList.append(el('div', 'muted', `Balance ${money(wallet.money)}  ·  Mood ${Math.round(wallet.data.mood)}%`));
  }

  // ------------------------------------------------------------------ vendor
  showVendor(show: boolean): void {
    this.vendorBox.classList.toggle('hidden', !show);
  }
  get vendorOpen(): boolean {
    return !this.vendorBox.classList.contains('hidden');
  }
  private vendorInfo = el('div');
  private vendorButtons = el('div', 'chips');
  private vendorClose = el('button', 'go', 'Clock out');
  private vendorBuilt = false;
  private buildVendor(): void {
    this.vendorBuilt = true;
    const b = this.vendorButtons;
    ITEMS.forEach((it, i) => {
      const bt = el('button', '', `${i + 1}  ${it}`);
      bt.addEventListener('click', () => this.onVendorItem(it));
      b.append(bt);
    });
    const serve = el('button', 'go', 'Serve (Enter)');
    serve.id = 'w-vendor-serve';
    serve.addEventListener('click', () => this.onVendorServe());
    const clear = el('button', 'warn', 'Clear (Backspace)');
    clear.addEventListener('click', () => this.onVendorClear());
    b.append(serve, clear);
    this.vendorClose.id = 'w-vendor-close';
    this.vendorClose.addEventListener('click', () => this.onVendorClose());
    this.vendorBody.append(el('h2', '', 'VENDOR SHIFT'), this.vendorInfo, this.vendorButtons, this.vendorClose, el('div', 'muted', 'Build exactly what the first customer ordered, then serve. Faster service pays more.'));
  }
  /** The buttons are created once so clicks never land on a node that is replaced mid-click; only the info block is rebuilt. */
  renderVendor(shift: VendorShift): void {
    if (!this.vendorBuilt) this.buildVendor();
    const b = this.vendorInfo;
    b.replaceChildren();
    b.append(el('div', 'muted', `Time ${Math.ceil(shift.time)} s of ${SHIFT_SECONDS}  ·  earned ${money(shift.earned)}  ·  served ${shift.served}  ·  wrong ${shift.mistakes}  ·  missed ${shift.missed}`));
    this.vendorButtons.classList.toggle('hidden', shift.done);
    this.vendorClose.classList.toggle('hidden', !shift.done);
    if (shift.done) {
      b.append(el('h2', '', `Shift over: you earned ${money(shift.earned)}`));
      return;
    }
    if (shift.orders.length === 0) b.append(el('div', 'order', 'Waiting for customers…'));
    shift.orders.forEach((o, i) => {
      const d = el('div', 'order');
      d.append(el('div', '', `${i === 0 ? '▶ ' : ''}Customer ${o.id}: ${o.wants.join(' + ')}`));
      const bar = el('div', 'bar');
      const fill = el('i');
      fill.style.width = `${Math.max(0, (o.patience / o.maxPatience) * 100)}%`;
      if (o.patience / o.maxPatience < 0.35) fill.style.background = '#ff6b5e';
      bar.append(fill);
      d.append(bar);
      b.append(d);
    });
    const tray = el('div', 'order', `Tray: ${shift.tray.length ? shift.tray.join(' + ') : '(empty)'}`);
    tray.id = 'w-tray';
    b.append(tray);
  }

  // ------------------------------------------------------------------ TV
  showTv(show: boolean): void {
    this.tv.classList.toggle('hidden', !show);
    // The broadcast replaces the walking HUD entirely.
    for (const e of [this.hud, this.raceBox, this.help, this.prompt]) e.style.visibility = show ? 'hidden' : '';
    if (show) this.root.classList.remove('hidden');
  }
  get tvOpen(): boolean {
    return !this.tv.classList.contains('hidden');
  }
  flickChannel(): void {
    this.staticT = 0.25;
  }
  renderTv(vm: TvViewModel, dt: number): void {
    this.tvCrt.style.display = vm.crt ? 'block' : 'none';
    this.tv.style.filter = vm.crt ? 'saturate(.55) contrast(1.15) sepia(.18)' : '';
    this.staticT = Math.max(0, this.staticT - dt);
    this.tvStatic.style.opacity = String(this.staticT > 0 ? 0.55 : 0);
    const race = vm.race;
    const lead = race.standings()[0];
    this.tvBug.textContent = `${vm.circuit.toUpperCase()}  ·  ${race.waiting || race.state === 'countdown' ? 'GRID' : `LAP ${Math.min(race.config.laps, (lead?.lapsDone ?? 0) + 1)}/${race.config.laps}`}`;
    this.tvChan.textContent = `${vm.channelLabel}  ·  ${vm.viewName}  ·  ${vm.tierName}`;
    const st = race.standings();
    // Timing tower: tier 0 shows the top 3 only, HD the top 10, full adds gaps.
    const rows = vm.graphics === 'basic' ? 3 : 10;
    this.tvTower.replaceChildren();
    if (vm.kind !== 'timing') {
      st.slice(0, rows).forEach((r, i) => {
        const d = el('div');
        const gap = i === 0 ? 'LEADER' : r.finished ? 'FIN' : r.retired ? 'OUT' : `+${race.gapAhead(r, st[0]).toFixed(1)}`;
        d.append(el('b', '', String(i + 1)), el('span', '', r.name.slice(0, 11).padEnd(11, ' ')));
        if (vm.graphics !== 'basic') d.append(el('span', '', gap));
        if (r === vm.focus) d.style.background = 'rgba(255,176,0,.3)';
        this.tvTower.append(d);
      });
    }
    // Timing wall (full table).
    this.tvWall.style.display = vm.kind === 'timing' ? 'block' : 'none';
    if (vm.kind === 'timing') {
      const t = el('table');
      const head = el('tr');
      for (const h of ['P', 'Driver', 'Gap', 'Last', 'Best', 'Tyres', 'Pits']) head.append(el('th', '', h));
      t.append(head);
      st.forEach((r, i) => {
        const tr = el('tr');
        const gap = i === 0 ? '-' : r.finished ? 'FIN' : r.retired ? 'OUT' : `+${race.gapAhead(r, st[0]).toFixed(1)}`;
        for (const c of [String(i + 1), r.name, gap, r.lastLap ? formatTime(r.lastLap) : '-', r.bestLap ? formatTime(r.bestLap) : '-', `${Math.round((1 - r.wearAvg) * 100)}%`, String(r.pitStops)]) tr.append(el('td', '', c));
        t.append(tr);
      });
      this.tvWall.replaceChildren(el('h2', '', 'TIMING WALL'), t);
    }
    // Telemetry (4K only).
    this.tvTele.style.display = vm.kind === 'telemetry' || (vm.graphics === 'full' && vm.kind === 'onboard') ? 'block' : 'none';
    if (this.tvTele.style.display === 'block') {
      const v = vm.focus.vehicle;
      this.tvTele.replaceChildren(
        el('div', '', vm.focus.name),
        el('div', '', `${Math.round(v.speed * 3.6)} km/h   gear ${v.powertrain.gear}`),
        el('div', '', `throttle ${Math.round(vm.focus.controls.throttle * 100)}%  brake ${Math.round(vm.focus.controls.brake * 100)}%`),
        el('div', '', `tyres ${Math.round((1 - vm.focus.wearAvg) * 100)}%  damage ${Math.round(v.damage.body * 100)}%`),
      );
    }
    const l = vm.line;
    this.tvCaption.replaceChildren(el('small', '', l ? `${l.who.toUpperCase()}` : 'COMMENTARY'), el('span', '', l ? l.text : '…'));
    this.tvHint.textContent = `↑/↓ channel · C camera · ←/→ driver · V voice ${vm.voice ? 'on' : 'off'} · P phone · Esc leave TV  ·  Camera: ${vm.focus.name}`;
  }

  // ------------------------------------------------------------------ home editor
  get editorOpen(): boolean {
    return !this.editor.classList.contains('hidden');
  }
  showEditor(show: boolean, wallet: Wallet): void {
    this.wallet = wallet;
    this.editor.classList.toggle('hidden', !show);
    if (show) {
      this.root.classList.remove('hidden');
      this.editorState.pending = null;
      this.editorState.selected = -1;
      this.editorState.msg = '';
      this.redrawEditor();
    }
  }

  private geometry() {
    const plan = this.wallet.plan;
    const cw = this.canvas.clientWidth || 800;
    const ch = this.canvas.clientHeight || 600;
    const scale = Math.max(6, Math.min((cw - 40) / plan.plotW, (ch - 60) / plan.plotD));
    const ox = Math.floor((cw - scale * plan.plotW) / 2);
    const oy = Math.floor((ch - scale * plan.plotD) / 2) + 10;
    return { plan, scale, ox, oy, cw, ch };
  }

  /** Mouse position in metres from the plot corner. */
  private metres(ev: MouseEvent): { x: number; y: number } {
    const g = this.geometry();
    const r = this.canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left - g.ox) / g.scale, y: (ev.clientY - r.top - g.oy) / g.scale };
  }

  /** Furniture cell (half-metre grid) under the mouse. */
  private cellAt(ev: MouseEvent): { x: number; y: number } {
    const m = this.metres(ev);
    return { x: Math.floor(m.x / CELL), y: Math.floor(m.y / CELL) };
  }

  /** The nearest wall edge to a point in metres (within 0.35 m), if there is a wall there. */
  private edgeAt(mx: number, my: number): { axis: 'h' | 'v'; x: number; y: number } | null {
    const plan = this.wallet.plan;
    const cands: Array<{ axis: 'h' | 'v'; x: number; y: number; d: number }> = [];
    const hx = Math.floor(mx);
    const hy = Math.round(my);
    cands.push({ axis: 'h', x: hx, y: hy, d: Math.abs(my - hy) });
    const vx = Math.round(mx);
    const vy = Math.floor(my);
    cands.push({ axis: 'v', x: vx, y: vy, d: Math.abs(mx - vx) });
    cands.sort((a, b) => a.d - b.d);
    for (const c of cands) if (c.d < 0.35 && edgeKind(plan, c.axis, c.x, c.y) !== 'none') return c;
    return null;
  }

  private itemAt(x: number, y: number): Placed | null {
    const items = this.wallet.items;
    // Furniture above rugs.
    const order = [...items].sort((a, b) => Number(!!furnitureDef(a.kind)?.floor) - Number(!!furnitureDef(b.kind)?.floor));
    for (const it of order) {
      const fp = footprint(it.kind, it.rot);
      if (x >= it.x && x < it.x + fp.w && y >= it.y && y < it.y + fp.d) return it;
    }
    return null;
  }

  /** Apply a building change to the current property. */
  private build(plan: import('../watch/plan').Plan, cost: number, refund: number, okMsg: string): void {
    const s = this.editorState;
    const r = this.wallet.rebuild(plan, cost, refund);
    if (typeof r === 'string') s.msg = r;
    else {
      const costTxt = cost > refund ? ` (−${money(cost - refund)})` : refund > cost ? ` (+${money(refund - cost)})` : '';
      s.msg = `${okMsg}${costTxt}${r ? ` ${r} item(s) went to your stash.` : ''}`;
      this.onEditorChange();
    }
    this.redrawEditor();
  }

  private bindEditor(): void {
    const c = this.canvas;
    c.addEventListener('mousemove', (e) => {
      const s = this.editorState;
      s.hover = this.cellAt(e);
      s.hoverM = this.metres(e);
      if (s.drag) {
        s.drag.x1 = Math.floor(s.hoverM.x);
        s.drag.y1 = Math.floor(s.hoverM.y);
      }
      this.drawEditorCanvas();
    });
    c.addEventListener('mousedown', (e) => {
      const s = this.editorState;
      if (s.tab !== 'build' || s.buildMode !== 'add' || e.button !== 0) return;
      const m = this.metres(e);
      s.drag = { x0: Math.floor(m.x), y0: Math.floor(m.y), x1: Math.floor(m.x), y1: Math.floor(m.y) };
    });
    const finishDrag = () => {
      const s = this.editorState;
      const d = s.drag;
      if (!d) return;
      s.drag = null;
      const rect = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0) + 1, d: Math.abs(d.y1 - d.y0) + 1 };
      const w = this.wallet;
      const res = addRoom(w.plan, rect, s.roomKind);
      if (typeof res === 'string') {
        s.msg = res;
        this.redrawEditor();
        return;
      }
      this.build(res.plan, roomCost(rect, s.roomKind), 0, `Built a ${rect.w}×${rect.d} m ${res.room.name.toLowerCase()}.`);
    };
    c.addEventListener('mouseup', finishDrag);
    c.addEventListener('mouseleave', () => {
      this.editorState.drag = null;
      this.editorState.hoverM = { x: -1, y: -1 };
      this.drawEditorCanvas();
    });
    c.addEventListener('click', (e) => {
      const s = this.editorState;
      const w = this.wallet;
      const m = this.metres(e);
      if (s.tab === 'build') {
        const room = roomAt(w.plan, Math.floor(m.x), Math.floor(m.y));
        if (s.buildMode === 'demolish') {
          if (!room) return;
          const r = demolishRoom(w.plan, room.id);
          if (typeof r === 'string') s.msg = r;
          else this.build(r.plan, 0, r.refund, `Knocked down the ${room.name.toLowerCase()}.`);
          this.redrawEditor();
        } else if (s.buildMode === 'divide') {
          if (!room) return;
          const at = Math.round(s.divideAxis === 'x' ? m.x : m.y);
          const r = divideRoom(w.plan, room.id, s.divideAxis, at);
          if (typeof r === 'string') s.msg = r;
          else this.build(r.plan, r.cost, 0, 'Built a dividing wall (with a door).');
          this.redrawEditor();
        }
        return;
      }
      if (s.tab === 'walls') {
        const e2 = this.edgeAt(m.x, m.y);
        if (!e2) {
          s.msg = 'Click on a wall.';
          this.redrawEditor();
          return;
        }
        const r = cycleEdge(w.plan, e2.axis, e2.x, e2.y);
        if (typeof r === 'string') s.msg = r;
        else this.build(r.plan, r.cost, r.refund, { wall: 'Wall rebuilt.', door: 'Door fitted.', open: 'Wall knocked through.', window: 'Window fitted.', none: '' }[r.state]);
        return;
      }
      if (s.tab === 'style') {
        const room = roomAt(w.plan, Math.floor(m.x), Math.floor(m.y));
        s.selRoom = room ? room.id : -1;
        this.redrawEditor();
        return;
      }
      if (s.tab !== 'place') return;
      const cell = this.cellAt(e);
      if (s.pending) {
        const def = furnitureDef(s.pending)!;
        const fp = footprint(s.pending, s.rot);
        const x = Math.round(cell.x - fp.w / 2 + 0.5 - 0.5);
        const y = Math.round(cell.y - fp.d / 2 + 0.5 - 0.5);
        if (canPlace(w.plan, w.items, s.pending, x, y, s.rot)) {
          const p = w.place(s.pending, x, y, s.rot);
          if (p) {
            s.msg = `Placed ${def.name}.`;
            if ((w.data.stash[s.pending] ?? 0) <= 0) s.pending = null;
            s.selected = p.id;
            this.onEditorChange();
          }
        } else s.msg = "It doesn't fit there.";
      } else if (s.selected >= 0) {
        const it = w.items.find((i) => i.id === s.selected);
        const hit = this.itemAt(cell.x, cell.y);
        if (it && hit && hit.id !== it.id) s.selected = hit.id;
        else if (it) {
          const fp = footprint(it.kind, it.rot);
          const x = Math.round(cell.x - fp.w / 2 + 0.5 - 0.5);
          const y = Math.round(cell.y - fp.d / 2 + 0.5 - 0.5);
          if (canPlace(w.plan, w.items, it.kind, x, y, it.rot, it.id)) {
            it.x = x;
            it.y = y;
            w.save();
            s.msg = 'Moved.';
            this.onEditorChange();
          } else s.msg = "It doesn't fit there.";
        }
      } else {
        const hit = this.itemAt(cell.x, cell.y);
        s.selected = hit ? hit.id : -1;
      }
      this.redrawEditor();
    });
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.editorState.pending = null;
      this.editorState.selected = -1;
      this.editorState.drag = null;
      this.redrawEditor();
    });
  }

  /** Keys while the editor is open: R rotate, Delete/X store, Esc/Tab close. Returns true if handled. */
  editorKey(code: string): boolean {
    const s = this.editorState;
    const w = this.wallet;
    if (code === 'Escape' || code === 'Tab') {
      this.onEditorClose();
      return true;
    }
    if (code === 'KeyR') {
      if (s.pending) s.rot = (((s.rot + 1) % 4) as 0 | 1 | 2 | 3);
      else {
        const it = w.items.find((i) => i.id === s.selected);
        if (it) {
          const rot = (((it.rot + 1) % 4) as 0 | 1 | 2 | 3);
          if (canPlace(w.plan, w.items, it.kind, it.x, it.y, rot, it.id)) {
            it.rot = rot;
            w.save();
            s.msg = 'Rotated.';
            this.onEditorChange();
          } else s.msg = 'No room to rotate it here.';
        }
      }
      this.redrawEditor();
      return true;
    }
    if (code === 'Delete' || code === 'KeyX') {
      if (s.selected >= 0 && w.store(s.selected)) {
        s.selected = -1;
        s.msg = 'Stored in your stash.';
        this.onEditorChange();
        this.redrawEditor();
      }
      return true;
    }
    return false;
  }

  redrawEditor(): void {
    this.renderSide();
    this.drawEditorCanvas();
  }

  private renderSide(): void {
    const s = this.editorState;
    const w = this.wallet;
    const side = this.side;
    side.replaceChildren();
    side.append(el('h2', '', 'HOME EDITOR'));
    const bal = el('div', 'muted', `Balance ${money(w.money)}  ·  ${w.here.name}`);
    bal.id = 'w-ed-balance';
    side.append(bal);
    const tabs = el('div', 'tabs');
    for (const [id, label] of [['place', 'Furnish'], ['build', 'Build'], ['walls', 'Walls'], ['style', 'Style'], ['shop', 'Shop'], ['props', 'Properties']] as const) {
      const b = el('button', s.tab === id ? 'sel' : '', label);
      b.id = `w-tab-${id}`;
      b.addEventListener('click', () => {
        s.tab = id;
        s.drag = null;
        s.pending = null;
        this.renderSide();
        this.drawEditorCanvas();
      });
      tabs.append(b);
    }
    side.append(tabs);
    const msg = el('div', 'muted', s.msg);
    msg.id = 'w-ed-msg';
    if (s.tab === 'place') this.sideFurnish(side);
    else if (s.tab === 'shop') {
      side.append(el('div', 'muted', 'TVs: a better TV means more channels, more commentators and better graphics. Pool and ping pong tables let visitors play with you.'));
      for (const def of FURNITURE) side.append(this.shopRow(def));
    } else if (s.tab === 'build') this.sideBuild(side);
    else if (s.tab === 'walls') {
      side.append(el('div', 'muted', 'Click a wall on the plan. Inside: wall → door → knocked through → wall. On the outside: wall → window → front door → wall. Doors and windows cost money; knocking through is free.'));
    } else if (s.tab === 'style') this.sideStyle(side);
    else this.sideProps(side);
    side.append(msg);
    const close = el('button', 'go', 'Done (Tab)');
    close.id = 'w-ed-close';
    close.style.marginTop = '12px';
    close.addEventListener('click', () => this.onEditorClose());
    side.append(close);
  }

  private sideFurnish(side: HTMLElement): void {
    const s = this.editorState;
    const w = this.wallet;
    side.append(el('div', 'muted', 'Click a piece below, then click the floor plan to place it. Click a placed piece to select it, then click a free spot to move it. R rotates, X stores, right-click cancels.'));
    const owned = Object.entries(w.data.stash).filter(([, n]) => (n ?? 0) > 0) as [FurnitureKind, number][];
    if (owned.length === 0) side.append(el('div', 'row', 'Your stash is empty. Buy furniture in the shop.'));
    for (const [kind, n] of owned) {
      const def = furnitureDef(kind)!;
      const row = el('div', 'row');
      row.append(el('span', '', `${def.name} × ${n}`));
      const b = el('button', s.pending === kind ? 'go' : '', s.pending === kind ? 'Placing…' : 'Place');
      b.dataset.kind = kind;
      b.addEventListener('click', () => {
        s.pending = kind;
        s.selected = -1;
        s.rot = 0;
        this.redrawEditor();
      });
      row.append(b);
      side.append(row);
    }
    const it = w.items.find((i) => i.id === s.selected);
    if (it) {
      const def = furnitureDef(it.kind)!;
      side.append(el('h2', '', `Selected: ${def.name}`));
      const row = el('div', 'chips');
      const rot = el('button', '', 'Rotate (R)');
      rot.addEventListener('click', () => this.editorKey('KeyR'));
      const store = el('button', '', 'Store (X)');
      store.id = 'w-ed-store';
      store.addEventListener('click', () => this.editorKey('KeyX'));
      const sell = el('button', 'warn', `Sell ${money(Math.floor(def.price * SELL_BACK))}`);
      sell.id = 'w-ed-sell';
      sell.addEventListener('click', () => {
        const got = w.sell(it.id);
        s.selected = -1;
        s.msg = `Sold for ${money(got)}.`;
        this.onEditorChange();
        this.redrawEditor();
      });
      row.append(rot, store, sell);
      side.append(row);
    }
  }

  private sideBuild(side: HTMLElement): void {
    const s = this.editorState;
    const w = this.wallet;
    const plan = w.plan;
    side.append(el('h2', '', 'Rooms'));
    const modes = el('div', 'chips');
    for (const [id, label] of [['add', 'Add room'], ['divide', 'Divide room'], ['demolish', 'Knock down']] as const) {
      const b = el('button', s.buildMode === id ? 'sel' : '', label);
      b.id = `w-build-${id}`;
      b.addEventListener('click', () => {
        s.buildMode = id;
        s.drag = null;
        this.redrawEditor();
      });
      modes.append(b);
    }
    side.append(modes);
    if (s.buildMode === 'add') {
      side.append(el('div', 'muted', `Drag on the plan to draw a room (touching your building or standing alone on the plot). ${money(roomCost({ x: 0, y: 0, w: 1, d: 1 }, s.roomKind))} per m² for this kind. A door is added to a neighbour.`));
      const sel = el('select');
      sel.id = 'w-room-kind';
      for (const k of ROOM_KINDS) sel.append(Object.assign(el('option', '', `${k.name} (${money(roomCost({ x: 0, y: 0, w: 1, d: 1 }, k.kind))}/m²)`), { value: k.kind }));
      sel.value = s.roomKind;
      sel.addEventListener('change', () => {
        s.roomKind = sel.value as RoomKind;
        this.redrawEditor();
      });
      side.append(sel);
    } else if (s.buildMode === 'divide') {
      side.append(el('div', 'muted', 'Click inside a room to put a new wall on the nearest grid line. Pick the direction:'));
      const ax = el('div', 'chips');
      for (const [id, label] of [['x', 'Wall top ↔ bottom'], ['y', 'Wall left ↔ right']] as const) {
        const b = el('button', s.divideAxis === id ? 'sel' : '', label);
        b.addEventListener('click', () => {
          s.divideAxis = id;
          this.redrawEditor();
        });
        ax.append(b);
      }
      side.append(ax);
    } else side.append(el('div', 'muted', 'Click a room to knock it down. You get 40 % of its building cost back. Furniture in it goes to your stash.'));
    side.append(el('h2', '', 'Land'));
    side.append(el('div', 'muted', `Plot ${plan.plotW} × ${plan.plotD} m  (max ${MAX_PLOT}). Land costs ${money(LAND_PRICE)} per m².`));
    for (const [label, dw, dd] of [['+2 m wider', 2, 0], ['+2 m deeper', 0, 2], ['+4 m both ways', 4, 4]] as const) {
      const r = expandPlot(plan, dw, dd);
      const row = el('div', 'row');
      row.append(el('span', '', label));
      const b = el('button', 'go', typeof r === 'string' ? 'Maxed' : `Buy ${money(r.cost)}`);
      b.dataset.land = `${dw},${dd}`;
      b.disabled = typeof r === 'string' || w.money < r.cost;
      b.addEventListener('click', () => {
        if (typeof r !== 'string') this.build(r.plan, r.cost, 0, 'Bought more land.');
      });
      row.append(b);
      side.append(row);
    }
  }

  private sideStyle(side: HTMLElement): void {
    const s = this.editorState;
    const w = this.wallet;
    const room = w.plan.rooms.find((r) => r.id === s.selRoom);
    if (!room) {
      side.append(el('div', 'muted', 'Click a room on the plan to restyle it.'));
      return;
    }
    side.append(el('h2', '', room.name));
    const apply = (style: Parameters<typeof paintRoom>[2]) => {
      const r = paintRoom(w.plan, room.id, style);
      if (typeof r === 'string') s.msg = r;
      else if (r.plan.rooms.length) this.build(r.plan, r.cost, 0, 'Redecorated.');
    };
    side.append(el('div', 'muted', 'Room use'));
    const kinds = el('div', 'chips');
    for (const k of ROOM_KINDS) {
      const b = el('button', room.kind === k.kind ? 'sel' : '', k.name);
      b.dataset.kind = k.kind;
      b.addEventListener('click', () => apply({ kind: k.kind }));
      kinds.append(b);
    }
    side.append(kinds);
    side.append(el('div', 'muted', 'Floor'));
    const floors = el('div', 'chips');
    for (const id of Object.keys(FLOORS) as FloorStyle[]) {
      const b = el('button', room.floor === id ? 'sel' : '', FLOORS[id].name);
      b.dataset.floor = id;
      b.addEventListener('click', () => apply({ floor: id }));
      floors.append(b);
    }
    side.append(floors);
    side.append(el('div', 'muted', 'Wall colour'));
    const cols = el('div', 'chips');
    for (const wc of WALL_COLORS) {
      const b = el('button', room.wall === wc.color ? 'sel' : '', '');
      b.title = wc.name;
      b.dataset.wall = String(wc.color);
      b.style.cssText = `width:30px;height:26px;background:#${wc.color.toString(16).padStart(6, '0')};border:2px solid ${room.wall === wc.color ? '#ffb000' : '#555'}`;
      b.addEventListener('click', () => apply({ wall: wc.color }));
      cols.append(b);
    }
    side.append(cols);
  }

  private sideProps(side: HTMLElement): void {
    const s = this.editorState;
    const w = this.wallet;
    side.append(el('h2', '', 'Your properties'));
    for (const p of w.data.props) {
      const live = p.pid === w.data.residence;
      const box = el('div', 'order');
      box.dataset.pid = String(p.pid);
      box.append(el('b', '', `${p.name}${live ? '  · you live here' : ''}${p.pid === w.data.here ? '  · viewing' : ''}`));
      box.append(el('div', 'muted', `${propertyType(p.typeId).name} · ${p.plan.rooms.length} room(s) · plot ${p.plan.plotW}×${p.plan.plotD} m · ${p.items.length} items`));
      const row = el('div', 'chips');
      const go = el('button', '', 'Go there');
      go.dataset.go = String(p.pid);
      go.disabled = p.pid === w.data.here;
      go.addEventListener('click', () => {
        w.goTo(p.pid);
        s.selected = -1;
        s.selRoom = -1;
        s.pending = null;
        s.msg = `Now viewing ${p.name}.`;
        this.onEditorChange();
        this.redrawEditor();
      });
      row.append(go);
      const mv = el('button', '', 'Move in');
      mv.dataset.movein = String(p.pid);
      mv.disabled = live;
      mv.addEventListener('click', () => {
        w.moveIn(p.pid);
        s.msg = `You live in ${p.name} now. Visitors will find you there.`;
        this.onEditorChange();
        this.redrawEditor();
      });
      row.append(mv);
      if (!live && w.data.props.length > 1) {
        const sell = el('button', 'warn', `Sell ${money(w.resaleValue(p.pid))}`);
        sell.dataset.sell = String(p.pid);
        sell.addEventListener('click', () => {
          const got = w.sellProperty(p.pid);
          s.msg = got ? `Sold ${p.name} for ${money(got)}.` : 'You cannot sell that.';
          this.onEditorChange();
          this.redrawEditor();
        });
        row.append(sell);
      }
      box.append(row);
      if (!live) box.append(this.bnbRow(p));
      side.append(box);
    }
    side.append(el('h2', '', 'Buy a property'));
    for (const t of PROPERTY_TYPES) {
      if (t.price <= 0) continue;
      const row = el('div', 'row');
      const label = el('span', '', `${t.name} (${t.plotW}×${t.plotD} m plot)`);
      label.title = t.blurb;
      row.append(label);
      const b = el('button', 'go', `Buy ${money(t.price)}`);
      b.dataset.buyprop = t.id;
      b.disabled = w.money < t.price;
      b.addEventListener('click', () => {
        const pid = w.buyProperty(t.id);
        if (pid !== null) {
          s.msg = `Bought the ${t.name}! Press Go there to work on it.`;
          this.onEditorChange();
        }
        this.redrawEditor();
      });
      row.append(b);
      side.append(row);
      side.append(el('div', 'muted', t.blurb));
    }
  }

  /** The Earth B&B controls of one (non-residence) property. */
  private bnbRow(p: import('../watch/save').Property): HTMLElement {
    const w = this.wallet;
    const s = this.editorState;
    const box = el('div');
    box.style.marginTop = '6px';
    const a = appeal(p);
    const fair = suggestedRate(p);
    box.append(el('div', 'muted', `Earth B&B: appeal ${a.score}${a.missing.length ? ` · needs ${a.missing.join(' and ')}` : ` · fair price ${money(fair)}/night`}`));
    const row = el('div', 'chips');
    if (p.bnb.listed) {
      box.append(el('div', 'muted', `Listed at ${money(p.bnb.rate)}/night · ${p.bnb.stays} stays${p.bnb.rating ? ` · ★ ${p.bnb.rating.toFixed(1)}` : ''}${p.bnb.guestUntil ? ' · guest staying now' : ''}`));
      const earned = el('span', 'won', `Earned ${money(p.bnb.earned)}`);
      earned.dataset.earned = String(p.pid);
      const col = el('button', 'go', 'Collect');
      col.dataset.collect = String(p.pid);
      col.disabled = p.bnb.earned < 1;
      col.addEventListener('click', () => {
        const got = collectBnb(w, p.pid);
        s.msg = `Collected ${money(got)} from ${p.name}.`;
        this.redrawEditor();
      });
      const un = el('button', '', 'Unlist');
      un.dataset.unlist = String(p.pid);
      un.addEventListener('click', () => {
        unlistProperty(w, p.pid);
        s.msg = `${p.name} is no longer on Earth B&B.`;
        this.redrawEditor();
      });
      row.append(earned, col, un);
    } else {
      const inp = el('input');
      inp.type = 'number';
      inp.min = '10';
      inp.style.width = '80px';
      inp.value = String(s.rates[p.pid] ?? fair);
      inp.dataset.rate = String(p.pid);
      inp.addEventListener('input', () => (s.rates[p.pid] = Number(inp.value)));
      const list = el('button', 'go', 'List on Earth B&B');
      list.dataset.list = String(p.pid);
      list.addEventListener('click', () => {
        const err = listProperty(w, p.pid, Number(inp.value));
        s.msg = err ?? `${p.name} is listed on Earth B&B. Guests will start arriving.`;
        this.redrawEditor();
      });
      row.append(el('span', 'muted', '$/night'), inp, list);
    }
    box.append(row);
    return box;
  }

  private shopRow(def: FurnitureDef): HTMLElement {
    const w = this.wallet;
    const row = el('div', 'row');
    const own = (w.data.stash[def.kind] ?? 0) + w.data.props.reduce((n, p) => n + p.items.filter((i) => i.kind === def.kind).length, 0);
    row.append(el('span', '', `${def.name}${def.tv !== undefined ? ` (TV tier ${def.tv + 1})` : ''}${own ? `  · own ${own}` : ''}`));
    const b = el('button', 'go', `Buy ${money(def.price)}`);
    b.dataset.buy = def.kind;
    b.disabled = w.money < def.price;
    b.addEventListener('click', () => {
      if (w.buyFurniture(def.kind)) {
        this.editorState.msg = `Bought ${def.name}. Find it in the Furnish tab.`;
        this.onEditorChange();
      }
      this.redrawEditor();
    });
    row.append(b);
    return row;
  }

  private drawEditorCanvas(): void {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.floor(c.clientWidth * dpr) || c.height !== Math.floor(c.clientHeight * dpr)) {
      c.width = Math.floor(c.clientWidth * dpr);
      c.height = Math.floor(c.clientHeight * dpr);
    }
    const g = this.geometry();
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#10131a';
    ctx.fillRect(0, 0, g.cw, g.ch);
    const { plan, scale: sc, ox, oy } = g;
    const col = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    const s = this.editorState;
    // Plot (garden) and its grid.
    ctx.fillStyle = '#35552b';
    ctx.fillRect(ox, oy, plan.plotW * sc, plan.plotD * sc);
    ctx.strokeStyle = 'rgba(255,255,255,.07)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= plan.plotW; x++) {
      ctx.beginPath();
      ctx.moveTo(ox + x * sc + 0.5, oy);
      ctx.lineTo(ox + x * sc + 0.5, oy + plan.plotD * sc);
      ctx.stroke();
    }
    for (let y = 0; y <= plan.plotD; y++) {
      ctx.beginPath();
      ctx.moveTo(ox, oy + y * sc + 0.5);
      ctx.lineTo(ox + plan.plotW * sc, oy + y * sc + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = '#7da36a';
    ctx.lineWidth = 2;
    ctx.strokeRect(ox, oy, plan.plotW * sc, plan.plotD * sc);
    // Rooms.
    for (const r of plan.rooms) {
      ctx.fillStyle = col(FLOORS[r.floor].color);
      ctx.fillRect(ox + r.x * sc, oy + r.y * sc, r.w * sc, r.d * sc);
      ctx.strokeStyle = 'rgba(0,0,0,.16)';
      ctx.lineWidth = 1;
      for (let i = 1; i < r.w; i++) {
        ctx.beginPath();
        ctx.moveTo(ox + (r.x + i) * sc + 0.5, oy + r.y * sc);
        ctx.lineTo(ox + (r.x + i) * sc + 0.5, oy + (r.y + r.d) * sc);
        ctx.stroke();
      }
      for (let j = 1; j < r.d; j++) {
        ctx.beginPath();
        ctx.moveTo(ox + r.x * sc, oy + (r.y + j) * sc + 0.5);
        ctx.lineTo(ox + (r.x + r.w) * sc, oy + (r.y + j) * sc + 0.5);
        ctx.stroke();
      }
      if (s.tab === 'style' && r.id === s.selRoom) {
        ctx.fillStyle = 'rgba(255,176,0,.25)';
        ctx.fillRect(ox + r.x * sc, oy + r.y * sc, r.w * sc, r.d * sc);
      }
    }
    // Furniture.
    const items = [...this.wallet.items].sort((a, b) => Number(!!furnitureDef(b.kind)?.floor) - Number(!!furnitureDef(a.kind)?.floor));
    const fc = sc * CELL;
    for (const it of items) {
      const def = furnitureDef(it.kind)!;
      const fp = footprint(it.kind, it.rot);
      ctx.fillStyle = col(def.color);
      ctx.globalAlpha = def.floor ? 0.75 : 1;
      ctx.fillRect(ox + it.x * fc + 1, oy + it.y * fc + 1, fp.w * fc - 2, fp.d * fc - 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = it.id === s.selected ? '#ffb000' : 'rgba(0,0,0,.5)';
      ctx.lineWidth = it.id === s.selected ? 3 : 1;
      ctx.strokeRect(ox + it.x * fc + 1, oy + it.y * fc + 1, fp.w * fc - 2, fp.d * fc - 2);
      ctx.fillStyle = '#fff';
      ctx.font = `${Math.max(9, Math.min(13, fc * 0.8))}px system-ui`;
      ctx.fillText(def.name, ox + it.x * fc + 4, oy + it.y * fc + 13, fp.w * fc - 6);
      const dx = [0, -1, 0, 1][it.rot];
      const dy = [1, 0, -1, 0][it.rot];
      const cx = it.x * fc + (fp.w * fc) / 2;
      const cy = it.y * fc + (fp.d * fc) / 2;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox + cx, oy + cy);
      ctx.lineTo(ox + cx + dx * Math.min(fp.w, fp.d) * fc * 0.4, oy + cy + dy * Math.min(fp.w, fp.d) * fc * 0.4);
      ctx.stroke();
    }
    // Walls, doors, windows.
    const hover = s.tab === 'walls' ? this.edgeAt(s.hoverM.x, s.hoverM.y) : null;
    for (const e of allEdges(plan)) {
      const x0 = ox + e.x * sc;
      const y0 = oy + e.y * sc;
      const x1 = e.axis === 'h' ? x0 + sc : x0;
      const y1 = e.axis === 'v' ? y0 + sc : y0;
      const isHover = hover && hover.axis === e.axis && hover.x === e.x && hover.y === e.y;
      ctx.lineCap = 'butt';
      if (e.kind === 'wall') {
        ctx.strokeStyle = isHover ? '#ffb000' : '#e9e3d6';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      } else {
        // wall stubs, then the gap's symbol
        ctx.strokeStyle = isHover ? '#ffb000' : '#e9e3d6';
        ctx.lineWidth = 5;
        const t = 0.12;
        const ax = x1 - x0;
        const ay = y1 - y0;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + ax * t, y0 + ay * t);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - ax * t, y1 - ay * t);
        ctx.stroke();
        if (e.kind === 'door') {
          ctx.strokeStyle = isHover ? '#ffb000' : '#b07a3c';
          ctx.lineWidth = 6;
        } else if (e.kind === 'window') {
          ctx.strokeStyle = isHover ? '#ffb000' : '#7ec8f2';
          ctx.lineWidth = 3;
        } else {
          ctx.strokeStyle = isHover ? '#ffb000' : 'rgba(233,227,214,.35)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
        }
        ctx.beginPath();
        ctx.moveTo(x0 + ax * t, y0 + ay * t);
        ctx.lineTo(x1 - ax * t, y1 - ay * t);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // Room names.
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.font = `600 ${Math.max(10, Math.min(14, sc * 0.5))}px system-ui`;
    for (const r of plan.rooms) {
      ctx.save();
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 3;
      ctx.fillText(`${r.name} · ${r.w * r.d} m²`, ox + r.x * sc + 6, oy + (r.y + r.d) * sc - 7, r.w * sc - 10);
      ctx.restore();
    }
    // Tool overlays.
    if (s.pending) {
      const fp = footprint(s.pending, s.rot);
      const x = Math.round(s.hover.x - fp.w / 2);
      const y = Math.round(s.hover.y - fp.d / 2);
      const ok = canPlace(plan, this.wallet.items, s.pending, x, y, s.rot);
      ctx.fillStyle = ok ? 'rgba(80,255,120,.5)' : 'rgba(255,80,80,.5)';
      ctx.fillRect(ox + x * fc, oy + y * fc, fp.w * fc, fp.d * fc);
    }
    if (s.tab === 'build') {
      if (s.buildMode === 'add') {
        const d = s.drag ?? { x0: Math.floor(s.hoverM.x), y0: Math.floor(s.hoverM.y), x1: Math.floor(s.hoverM.x), y1: Math.floor(s.hoverM.y) };
        if (s.hoverM.x >= 0 || s.drag) {
          const rect = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0) + 1, d: Math.abs(d.y1 - d.y0) + 1 };
          const err = roomRectOk(plan, rect);
          ctx.fillStyle = err ? 'rgba(255,80,80,.4)' : 'rgba(80,255,120,.4)';
          ctx.fillRect(ox + rect.x * sc, oy + rect.y * sc, rect.w * sc, rect.d * sc);
          ctx.fillStyle = '#fff';
          ctx.font = '600 13px system-ui';
          ctx.fillText(err ?? `${rect.w}×${rect.d} m · ${money(roomCost(rect, s.roomKind))}`, ox + rect.x * sc + 4, oy + rect.y * sc + 16);
        }
      } else if (s.buildMode === 'demolish') {
        const r = roomAt(plan, Math.floor(s.hoverM.x), Math.floor(s.hoverM.y));
        if (r) {
          ctx.fillStyle = 'rgba(255,80,80,.35)';
          ctx.fillRect(ox + r.x * sc, oy + r.y * sc, r.w * sc, r.d * sc);
        }
      } else {
        const r = roomAt(plan, Math.floor(s.hoverM.x), Math.floor(s.hoverM.y));
        if (r) {
          ctx.strokeStyle = '#ffb000';
          ctx.lineWidth = 3;
          ctx.beginPath();
          if (s.divideAxis === 'x') {
            const at = Math.round(s.hoverM.x);
            if (at > r.x && at < r.x + r.w) {
              ctx.moveTo(ox + at * sc, oy + r.y * sc);
              ctx.lineTo(ox + at * sc, oy + (r.y + r.d) * sc);
            }
          } else {
            const at = Math.round(s.hoverM.y);
            if (at > r.y && at < r.y + r.d) {
              ctx.moveTo(ox + r.x * sc, oy + at * sc);
              ctx.lineTo(ox + (r.x + r.w) * sc, oy + at * sc);
            }
          }
          ctx.stroke();
        }
      }
    }
  }
}
