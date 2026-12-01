// A realistic phone: bezel, status bar, home screen with app icons, app screens and a home indicator.
// Generic design (no brand marks). Apps: Messages (conversation style texting), Bets, Takeout, Maps, Settings.

export interface SmsView {
  from: string;
  to: string;
  body: string;
  t: number;
}
export interface TakeoutItem {
  id: string;
  name: string;
  price: number;
  mood: number;
}
export interface TakeoutOrder {
  name: string;
  readyAt: number;
  placedAt: number;
}
export interface DirEntry {
  address: string;
  owner: string;
  homeName: string;
  rooms: number;
  visitors: number;
  online: boolean;
}

export const PHONE_CSS = `
#w-phone{z-index:6;position:absolute;right:34px;bottom:18px;width:300px;height:min(620px,94vh);pointer-events:auto;padding:0;border-radius:44px;
  background:linear-gradient(145deg,#3b3f4a,#15171c);box-shadow:0 0 0 2px #0a0b0e,0 22px 60px rgba(0,0,0,.65),inset 0 0 0 2px #50545f;padding:10px}
#w-phone.hidden{display:none!important}
#w-phone .p-screen{position:relative;width:100%;height:100%;border-radius:34px;overflow:hidden;background:#fff;color:#111;display:flex;flex-direction:column;font-size:14px}
#w-phone .p-status{height:34px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 22px;font-weight:700;font-size:13px;position:relative;z-index:3;color:inherit}
#w-phone .p-island{position:absolute;left:50%;top:8px;transform:translateX(-50%);width:84px;height:22px;border-radius:12px;background:#000}
#w-phone .p-sys{display:flex;gap:5px;align-items:center}
#w-phone .p-bars{display:flex;gap:1.5px;align-items:flex-end;height:11px}
#w-phone .p-bars i{display:block;width:3px;background:currentColor;border-radius:1px}
#w-phone .p-batt{width:22px;height:11px;border:1.5px solid currentColor;border-radius:3.5px;position:relative;opacity:.9}
#w-phone .p-batt i{position:absolute;inset:1.5px;background:currentColor;border-radius:1.5px;width:72%}
#w-phone .p-body{flex:1;min-height:0;position:relative;display:flex;flex-direction:column}
#w-phone .p-view{position:absolute;inset:0;display:none;flex-direction:column;min-height:0}
#w-phone .p-view.on{display:flex}
#w-phone .p-homebar{height:22px;flex:none;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:3}
#w-phone .p-homebar i{display:block;width:104px;height:5px;border-radius:3px;background:#111;opacity:.85}
#w-phone.dark .p-homebar i{background:#fff}
/* home screen */
#w-phone .p-screen.home{background:linear-gradient(160deg,#2b5876 0%,#4e4376 55%,#c26a7a 120%);color:#fff}
#w-phone .p-clock{text-align:center;margin:12px 0 6px;font-size:54px;font-weight:300;letter-spacing:-1px;line-height:1}
#w-phone .p-date{text-align:center;font-size:13px;opacity:.85;margin-bottom:18px}
#w-phone .p-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 4px;padding:0 14px}
#w-phone .p-app{background:none!important;border:0;color:#fff!important;padding:0!important;display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11px!important;font-weight:600!important;position:relative}
#w-phone .p-app .ic{width:54px;height:54px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:27px;box-shadow:0 2px 6px rgba(0,0,0,.3)}
#w-phone .p-badge{position:absolute;right:2px;top:-5px;background:#ff3b30;color:#fff;border-radius:10px;min-width:19px;height:19px;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 5px;box-shadow:0 0 0 2px rgba(0,0,0,.15)}
#w-phone .p-dock{margin:auto 12px 8px;padding:10px;border-radius:26px;background:rgba(255,255,255,.22);display:flex;justify-content:space-around;backdrop-filter:blur(8px)}
#w-phone .p-view[data-view="bets"] .p-head{background:#12141a;border-color:#2a2d36;color:#fff}
#w-phone input:focus{outline:none}
#w-phone .p-compose input:focus{border-color:#0a84ff!important}
/* app header */
#w-phone .p-head{flex:none;padding:6px 16px 8px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #e5e5ea;background:#f8f8f9}
#w-phone .p-head h3{margin:0;font-size:19px}
#w-phone .p-large{font-size:30px;font-weight:800;margin:4px 16px 8px}
#w-phone .p-link{background:none!important;border:0;color:#0a7cff!important;padding:4px!important;font-weight:600!important;font-size:15px!important}
#w-phone .p-link:hover{background:none!important;opacity:.7}
#w-phone .p-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden}
/* conversation list */
#w-phone .p-conv{display:flex;gap:10px;padding:9px 14px;align-items:center;cursor:pointer;border-bottom:1px solid #f0f0f2;position:relative}
#w-phone .p-conv:hover{background:#f5f5f7}
#w-phone .p-av{width:40px;height:40px;border-radius:50%;flex:none;background:linear-gradient(#a6abb8,#7d8294);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:15px}
#w-phone .p-cm{min-width:0;flex:1}
#w-phone .p-cn{display:flex;justify-content:space-between;gap:6px;font-weight:700}
#w-phone .p-cn span:last-child{font-weight:400;color:#8a8a8e;font-size:12px}
#w-phone .p-cp{color:#8a8a8e;font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
#w-phone .p-unread{width:10px;height:10px;border-radius:50%;background:#0a7cff;flex:none}
/* thread */
#w-phone .p-thread-head{flex:none;display:flex;flex-direction:column;align-items:center;padding:2px 10px 6px;border-bottom:1px solid #e5e5ea;background:#f8f8f9;position:relative}
#w-phone .p-thread-head .back{position:absolute;left:8px;top:8px}
#w-phone .p-thread-head .p-av{width:34px;height:34px;font-size:13px}
#w-phone .p-thread-head b{font-size:11px;margin-top:2px}
#w-phone .p-msgs{flex:1;min-height:0;overflow-y:auto;padding:10px 10px 6px;display:flex;flex-direction:column}
#w-phone .p-time{align-self:center;color:#8a8a8e;font-size:11px;margin:8px 0 4px;font-weight:600}
#w-phone .p-b{max-width:76%;padding:7px 12px;border-radius:18px;margin-top:2px;line-height:1.28;word-break:break-word;position:relative;font-size:14.5px}
#w-phone .p-b.me{align-self:flex-end;background:#0a84ff;color:#fff}
#w-phone .p-b.them{align-self:flex-start;background:#e9e9eb;color:#000}
#w-phone .p-b.gap{margin-top:8px}
#w-phone .p-b.tail.me::after{content:'';position:absolute;right:-6px;bottom:0;width:14px;height:14px;background:#0a84ff;border-bottom-left-radius:14px 12px;clip-path:path('M0 0 L0 14 L14 14 Q5 12 0 0Z')}
#w-phone .p-b.tail.them::after{content:'';position:absolute;left:-6px;bottom:0;width:14px;height:14px;background:#e9e9eb;clip-path:path('M14 0 L14 14 L0 14 Q9 12 14 0Z')}
#w-phone .p-deliv{align-self:flex-end;color:#8a8a8e;font-size:11px;margin:2px 4px 0}
#w-phone .p-compose{flex:none;display:flex;gap:8px;align-items:center;padding:6px 10px 8px;background:#fff}
#w-phone .p-compose input{flex:1;min-width:0;border-radius:18px!important;border:1px solid #c7c7cc!important;background:#fff!important;color:#000!important;padding:7px 13px!important;font-size:14.5px}
#w-phone .p-send{width:30px;height:30px;border-radius:50%!important;padding:0!important;background:#0a84ff!important;color:#fff!important;font-size:16px!important;line-height:30px;flex:none}
#w-phone .p-send:disabled{background:#c7c7cc!important}
#w-phone .p-to{display:flex;gap:6px;align-items:center;padding:8px 14px;border-bottom:1px solid #e5e5ea}
#w-phone .p-to input{flex:1;border:0!important;background:none!important;color:#000!important;font-size:15px}
#w-phone .p-err{color:#ff3b30;font-size:12px;text-align:center;padding:2px 10px}
#w-phone .p-empty{color:#8a8a8e;text-align:center;padding:30px 24px;font-size:13px}
/* generic app pages */
#w-phone .p-page{padding:10px 14px}
#w-phone .p-card{background:#f2f2f7;border-radius:12px;padding:10px 12px;margin:8px 0}
#w-phone .p-card .row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #e0e0e6;font-size:14px}
#w-phone .p-card .row:last-child{border-bottom:0}
#w-phone .p-card .m{color:#8a8a8e}
#w-phone .p-card button,#w-phone .p-page>button{background:#0a84ff!important;color:#fff!important;border-radius:14px!important;padding:5px 12px!important;font-size:13px!important}
#w-phone .p-card button:disabled{background:#c7c7cc!important}
#w-phone .p-bar{height:6px;border-radius:3px;background:#dcdce2;overflow:hidden;margin-top:4px}
#w-phone .p-bar i{display:block;height:100%;background:#34c759}
#w-phone .p-bets{padding:8px 10px;color:#fff;background:#12141a;flex:1;min-height:0;overflow:auto}
#w-phone .p-bets h2{font-size:16px!important}
#w-phone .p-bets .bet-table{font-size:12px}
#w-phone .p-page input{width:100%;border-radius:10px!important;border:1px solid #c7c7cc!important;background:#fff!important;color:#000!important;padding:8px 10px!important;margin:6px 0}
`;

const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayTime = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same ? hm(t) : `${d.toLocaleDateString([], { weekday: 'short' })} ${hm(t)}`;
};
const money = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export const RACE_CONTROL = '555-0100';
export const contactName = (phone: string): string => (phone === RACE_CONTROL ? 'Race Control' : phone);
const initials = (phone: string): string => (phone === RACE_CONTROL ? 'RC' : phone.replace(/\D/g, '').slice(-2));

type View = 'home' | 'messages' | 'thread' | 'new' | 'bets' | 'food' | 'maps' | 'settings';

/** Conversations: messages grouped by the other party's number. */
export function conversations(inbox: ReadonlyArray<SmsView>, me: string): Array<{ with: string; last: SmsView; msgs: SmsView[] }> {
  const by = new Map<string, SmsView[]>();
  for (const m of inbox) {
    const other = m.from === me ? m.to : m.from;
    (by.get(other) ?? by.set(other, []).get(other)!).push(m);
  }
  return [...by.entries()].map(([w, msgs]) => ({ with: w, last: msgs[msgs.length - 1], msgs })).sort((a, b) => b.last.t - a.last.t);
}

export class PhoneUi {
  readonly root = el('div', 'hidden');
  private readonly screen = el('div', 'p-screen home');
  private readonly clock = el('span');
  private readonly body = el('div', 'p-body');
  private readonly views = new Map<View, HTMLElement>();
  private view: View = 'home';
  private inbox: SmsView[] = [];
  private unread = new Set<string>();
  private thread = '';
  phone = '';
  address = '';
  name = 'Guest';
  // Home screen pieces
  private bigClock = el('div', 'p-clock');
  private bigDate = el('div', 'p-date');
  private badge = el('span', 'p-badge hidden');
  // Messages
  private convList = el('div', 'p-scroll');
  private threadHead = el('div', 'p-thread-head');
  private msgs = el('div', 'p-msgs');
  private compose = el('input');
  private sendBtn = el('button', 'p-send', '↑');
  private err = el('div', 'p-err');
  private toInput = el('input');
  private newErr = el('div', 'p-err');
  // Takeout
  private foodList = el('div', 'p-card');
  private orderList = el('div', 'p-card');
  private foodMsg = el('div', 'p-err');
  private foodKey = '';
  // Maps
  private dirList = el('div', 'p-card');
  private addrInput = el('input');
  private mapsMsg = el('div', 'p-err');
  // Settings
  private settings = el('div', 'p-page');
  // Callbacks
  onSend: (to: string, body: string) => void = () => {};
  onClose: () => void = () => {};
  onOrder: (foodId: string) => string = () => '';
  onVisit: (address: string) => void = () => {};
  onDirectory: () => void = () => {};
  onGoHome: () => void = () => {};
  onOpenApp: (v: string) => void = () => {};

  constructor(betPanel: HTMLElement) {
    this.root.id = 'w-phone';
    this.root.append(this.screen);
    const status = el('div', 'p-status');
    const sys = el('div', 'p-sys');
    const bars = el('div', 'p-bars');
    for (const h of [4, 6, 8, 11]) {
      const i = el('i');
      i.style.height = `${h}px`;
      bars.append(i);
    }
    const batt = el('div', 'p-batt');
    batt.append(el('i'));
    sys.append(bars, batt);
    status.append(this.clock, el('div', 'p-island'), sys);
    const homebar = el('div', 'p-homebar');
    homebar.append(el('i'));
    homebar.title = 'Home';
    homebar.addEventListener('click', () => this.show('home'));
    this.screen.append(status, this.body, homebar);
    this.build(betPanel);
    this.show('home');
    window.setInterval(() => this.tickClock(), 5000);
    this.tickClock();
  }

  private tickClock(): void {
    const now = Date.now();
    this.clock.textContent = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '');
    this.bigClock.textContent = this.clock.textContent;
    this.bigDate.textContent = new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  }

  private addView(v: View): HTMLElement {
    const e = el('div', 'p-view');
    e.dataset.view = v;
    this.views.set(v, e);
    this.body.append(e);
    return e;
  }

  private build(betPanel: HTMLElement): void {
    // ---- home screen
    const home = this.addView('home');
    const grid = el('div', 'p-grid');
    const icons: Array<[View, string, string, string]> = [
      ['messages', 'Messages', '💬', 'linear-gradient(#5be26b,#1fb53a)'],
      ['bets', 'Bets', '🎲', 'linear-gradient(#ffb340,#ff7a00)'],
      ['food', 'Takeout', '🍔', 'linear-gradient(#ff6b5e,#d92b1c)'],
      ['maps', 'Maps', '🗺️', 'linear-gradient(#5ac8fa,#1e7fe0)'],
      ['settings', 'Settings', '⚙️', 'linear-gradient(#9a9ea8,#5d616b)'],
    ];
    for (const [v, label, glyph, bg] of icons) {
      const b = el('button', 'p-app');
      b.dataset.app = v;
      const ic = el('span', 'ic', glyph);
      ic.style.background = bg;
      b.append(ic, el('span', '', label));
      if (v === 'messages') b.append(this.badge);
      b.addEventListener('click', () => this.show(v));
      grid.append(b);
    }
    home.append(this.bigClock, this.bigDate, grid);
    // ---- messages list
    const msgs = this.addView('messages');
    const head = el('div', 'p-head');
    const compose = el('button', 'p-link', '✎');
    compose.id = 'p-compose';
    compose.title = 'New message';
    compose.style.marginLeft = 'auto';
    compose.style.fontSize = '20px';
    compose.addEventListener('click', () => this.show('new'));
    head.append(el('h3', '', 'Messages'), compose);
    msgs.append(head, this.convList);
    // ---- thread
    const th = this.addView('thread');
    const back = el('button', 'p-link back', '‹ Messages');
    back.id = 'p-back';
    back.addEventListener('click', () => this.show('messages'));
    this.threadHead.append(back);
    this.compose.placeholder = 'Text Message';
    this.compose.maxLength = 300;
    this.compose.id = 'p-input';
    this.sendBtn.id = 'p-send';
    this.sendBtn.disabled = true;
    this.compose.addEventListener('input', () => (this.sendBtn.disabled = !this.compose.value.trim()));
    this.compose.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.send();
      if (e.key === 'Escape') this.onClose();
    });
    this.sendBtn.addEventListener('click', () => this.send());
    const bar = el('div', 'p-compose');
    bar.append(this.compose, this.sendBtn);
    th.append(this.threadHead, this.msgs, this.err, bar);
    // ---- new message
    const nw = this.addView('new');
    const nh = el('div', 'p-head');
    const cancel = el('button', 'p-link', 'Cancel');
    cancel.addEventListener('click', () => this.show('messages'));
    nh.append(cancel, el('h3', '', 'New Message'));
    nh.querySelector('h3')!.setAttribute('style', 'font-size:16px;margin:0 auto');
    const to = el('div', 'p-to');
    this.toInput.placeholder = '555-0123';
    this.toInput.id = 'p-to';
    this.toInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.startThread();
      if (e.key === 'Escape') this.onClose();
    });
    const go = el('button', 'p-link', 'Next');
    go.id = 'p-to-go';
    go.addEventListener('click', () => this.startThread());
    to.append(el('span', '', 'To:'), this.toInput, go);
    nw.append(nh, to, this.newErr, el('div', 'p-empty', 'Type the phone number of the person you want to text. Race Control is 555-0100.'));
    // ---- bets
    const bets = this.addView('bets');
    const bh = el('div', 'p-head');
    bh.append(el('h3', '', 'Bets'));
    const bwrap = el('div', 'p-bets');
    bwrap.append(betPanel);
    bets.append(bh, bwrap);
    // ---- takeout
    const food = this.addView('food');
    const fh = el('div', 'p-head');
    fh.append(el('h3', '', 'Takeout'));
    const fp = el('div', 'p-scroll p-page');
    fp.append(el('div', 'p-empty', 'Paddock Kitchen · delivered to wherever you are.'), this.foodList, this.foodMsg, el('b', '', 'Your orders'), this.orderList);
    food.append(fh, fp);
    // ---- maps
    const maps = this.addView('maps');
    const mh = el('div', 'p-head');
    mh.append(el('h3', '', 'Maps'));
    const mp = el('div', 'p-scroll p-page');
    this.addrInput.placeholder = 'Address, e.g. 12 Apex Road';
    this.addrInput.id = 'p-addr';
    this.addrInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.visit();
      if (e.key === 'Escape') this.onClose();
    });
    const visit = el('button', '', 'Go there');
    visit.id = 'p-visit';
    visit.addEventListener('click', () => this.visit());
    mp.append(this.addrInput, visit, this.mapsMsg, el('b', '', 'Homes on the map'), this.dirList);
    maps.append(mh, mp);
    // ---- settings
    const st = this.addView('settings');
    const sh = el('div', 'p-head');
    sh.append(el('h3', '', 'Settings'));
    const sp = el('div', 'p-scroll');
    sp.append(this.settings);
    st.append(sh, sp);
  }

  // ------------------------------------------------------------------ navigation
  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(view: View = 'home'): void {
    this.root.classList.remove('hidden');
    this.show(view);
  }
  close(): void {
    this.root.classList.add('hidden');
  }
  get current(): View {
    return this.view;
  }

  show(v: View): void {
    this.view = v;
    for (const [k, e] of this.views) e.classList.toggle('on', k === v);
    this.screen.classList.toggle('home', v === 'home');
    this.root.classList.toggle('dark', v === 'home' || v === 'bets');
    this.screen.style.background = v === 'bets' ? '#12141a' : '';
    this.screen.style.color = v === 'home' ? '' : v === 'bets' ? '#fff' : '#111';
    if (v === 'messages') this.renderConversations();
    if (v === 'thread') {
      this.unread.delete(this.thread);
      this.renderThread();
      this.updateBadge();
      window.setTimeout(() => this.compose.focus(), 0);
    }
    if (v === 'new') {
      this.toInput.value = '';
      this.newErr.textContent = '';
      window.setTimeout(() => this.toInput.focus(), 0);
    }
    if (v === 'maps') this.onDirectory();
    if (v === 'settings') this.renderSettings();
    this.onOpenApp(v);
  }

  // ------------------------------------------------------------------ messages
  setIdentity(phone: string, address: string, name: string): void {
    this.phone = phone;
    this.address = address;
    this.name = name;
    if (this.view === 'settings') this.renderSettings();
  }

  setInbox(msgs: SmsView[]): void {
    this.inbox = msgs.slice();
    if (this.view === 'messages') this.renderConversations();
  }

  /** A text arrived (or was sent by this phone from another device). */
  addSms(m: SmsView): void {
    this.inbox.push(m);
    const other = m.from === this.phone ? m.to : m.from;
    const viewing = this.isOpen && this.view === 'thread' && this.thread === other;
    if (m.from !== this.phone && !viewing) this.unread.add(other);
    this.updateBadge();
    if (this.view === 'messages') this.renderConversations();
    if (this.view === 'thread' && this.thread === other) this.renderThread();
  }

  get unreadCount(): number {
    return this.unread.size;
  }

  private updateBadge(): void {
    this.badge.textContent = String(this.unread.size);
    this.badge.classList.toggle('hidden', this.unread.size === 0);
  }

  showSmsError(error: string): void {
    this.err.textContent = error;
    this.newErr.textContent = error;
  }

  private renderConversations(): void {
    const list = conversations(this.inbox, this.phone);
    this.convList.replaceChildren();
    if (!list.length) {
      this.convList.append(el('div', 'p-empty', `No messages yet. Tap ✎ to text someone. Your number is ${this.phone || '…'}.`));
      return;
    }
    for (const c of list) {
      const row = el('div', 'p-conv');
      row.dataset.with = c.with;
      const av = el('div', 'p-av', initials(c.with));
      const mid = el('div', 'p-cm');
      const top = el('div', 'p-cn');
      top.append(el('span', '', contactName(c.with)), el('span', '', dayTime(c.last.t)));
      mid.append(top, el('div', 'p-cp', (c.last.from === this.phone ? 'You: ' : '') + c.last.body));
      row.append(av, mid);
      if (this.unread.has(c.with)) row.append(el('div', 'p-unread'));
      row.addEventListener('click', () => this.openThread(c.with));
      this.convList.append(row);
    }
  }

  openThread(withPhone: string): void {
    this.thread = withPhone;
    this.err.textContent = '';
    this.root.classList.remove('hidden');
    this.show('thread');
  }

  private startThread(): void {
    const n = this.toInput.value.trim();
    if (!/^\d{3}-\d{4}$/.test(n)) {
      this.newErr.textContent = 'Enter a number like 555-0123.';
      return;
    }
    if (n === this.phone) {
      this.newErr.textContent = 'That is your own number.';
      return;
    }
    this.openThread(n);
  }

  private renderThread(): void {
    const w = this.thread;
    this.threadHead.querySelectorAll('.p-av,b').forEach((n) => n.remove());
    this.threadHead.append(el('div', 'p-av', initials(w)), el('b', '', contactName(w)));
    const msgs = this.inbox.filter((m) => (m.from === this.phone && m.to === w) || (m.to === this.phone && m.from === w));
    this.msgs.replaceChildren();
    if (!msgs.length) this.msgs.append(el('div', 'p-empty', `Send the first message to ${contactName(w)}.`));
    let lastT = 0;
    msgs.forEach((m, i) => {
      if (m.t - lastT > 15 * 60_000) this.msgs.append(el('div', 'p-time', dayTime(m.t)));
      lastT = m.t;
      const me = m.from === this.phone;
      const next = msgs[i + 1];
      const prev = msgs[i - 1];
      const b = el('div', `p-b ${me ? 'me' : 'them'}`, m.body);
      if (!next || (next.from === this.phone) !== me || next.t - m.t > 15 * 60_000) b.classList.add('tail');
      if (prev && (prev.from === this.phone) !== me) b.classList.add('gap');
      this.msgs.append(b);
    });
    const lastMine = [...msgs].reverse().find((m) => m.from === this.phone);
    if (lastMine && msgs[msgs.length - 1] === lastMine) this.msgs.append(el('div', 'p-deliv', 'Delivered'));
    this.msgs.scrollTop = this.msgs.scrollHeight;
  }

  private send(): void {
    const body = this.compose.value.trim();
    if (!body || !this.thread) return;
    this.err.textContent = '';
    this.onSend(this.thread, body);
    this.compose.value = '';
    this.sendBtn.disabled = true;
  }

  // ------------------------------------------------------------------ takeout
  setTakeout(items: ReadonlyArray<TakeoutItem>, money_: number, orders: ReadonlyArray<TakeoutOrder>, now: number): void {
    const key = items.map((i) => i.id).join() + Math.floor(money_);
    if (key !== this.foodKey) {
      this.foodKey = key;
      this.foodList.replaceChildren();
      for (const f of items) {
        const row = el('div', 'row');
        const label = el('span', '', f.name);
        label.append(el('span', 'm', `  ${money(f.price)}`));
        const b = el('button', '', 'Order');
        b.dataset.food = f.id;
        b.disabled = money_ < f.price;
        b.addEventListener('click', () => {
          this.foodMsg.textContent = this.onOrder(f.id);
        });
        row.append(label, b);
        this.foodList.append(row);
      }
    }
    this.orderList.replaceChildren();
    if (!orders.length) this.orderList.append(el('div', 'm', 'Nothing on the way.'));
    for (const o of orders) {
      const left = Math.max(0, Math.ceil((o.readyAt - now) / 1000));
      const row = el('div');
      row.append(el('div', '', `${o.name} · arriving in ${left}s`));
      const bar = el('div', 'p-bar');
      const fill = el('i');
      fill.style.width = `${Math.min(100, Math.max(0, ((now - o.placedAt) / (o.readyAt - o.placedAt)) * 100))}%`;
      bar.append(fill);
      row.append(bar);
      this.orderList.append(row);
    }
  }

  // ------------------------------------------------------------------ maps
  setDirectory(list: ReadonlyArray<DirEntry>): void {
    this.dirList.replaceChildren();
    if (!list.length) this.dirList.append(el('div', 'm', 'No homes listed yet.'));
    for (const h of list.slice(0, 12)) {
      const row = el('div', 'row');
      const label = el('span', '', `${h.address}`);
      label.append(el('div', 'm', `${h.owner}${h.online ? ' · online' : ''} · ${h.rooms} room(s)${h.visitors ? ` · ${h.visitors} here` : ''}`));
      const b = el('button', '', 'Visit');
      b.dataset.visit = h.address;
      b.addEventListener('click', () => this.onVisit(h.address));
      row.append(label, b);
      this.dirList.append(row);
    }
  }
  setMapsMessage(text: string): void {
    this.mapsMsg.textContent = text;
  }
  private visit(): void {
    const a = this.addrInput.value.trim();
    if (a) this.onVisit(a);
  }

  // ------------------------------------------------------------------ settings
  private renderSettings(): void {
    this.settings.replaceChildren();
    const card = el('div', 'p-card');
    const add = (k: string, v: string, id?: string) => {
      const r = el('div', 'row');
      r.append(el('span', '', k), el('span', 'm', v));
      if (id) r.lastElementChild!.id = id;
      card.append(r);
    };
    add('Name', this.name);
    add('Phone number', this.phone || '…', 'p-myphone');
    add('Home address', this.address || '…', 'p-myaddr');
    this.settings.append(card, el('div', 'p-empty', 'Give your number to friends so they can text you. Give your address so they can visit your home from Maps.'));
  }
}
