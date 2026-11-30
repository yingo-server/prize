/* ============================================================
   dev/mock-browser.mjs — 极简浏览器环境 mock
   供 dev/tests.mjs 在 Node 中直接跑纯逻辑层（prize/config/sfx/state）
   只 mock 用得到的 API，不模拟渲染
   ============================================================ */

/* ---------- Mock AudioContext ---------- */
class MockParam {
  constructor(v = 0) { this.value = v; this.events = []; }
  setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) {
    if (!(v > 0)) throw new RangeError(`exponentialRampToValueAtTime: ${v} 非正数`);
    this.value = v; this.events.push(['exp', v, t]); return this;
  }
  linearRampToValueAtTime(v, t) { this.value = v; return this; }
  setTargetAtTime(v, t, c) { this.value = v; this.events.push(['target', v, t, c]); return this; }
  setValueCurveAtTime(curve, t, d) { this.value = curve[curve.length - 1]; return this; }
  cancelScheduledValues() { return this; }
}

class MockNode {
  constructor(type) { this.type = type; this.connected = []; }
  connect(n) { this.connected.push(n); return n; }
  disconnect() { this.connected = []; }
}

class MockGain extends MockNode {
  constructor() { super('gain'); this.gain = new MockParam(1); }
}
class MockOsc extends MockNode {
  constructor() { super('oscillator'); this.frequency = new MockParam(440); this.type = 'sine'; this.started = false; this.stopped = false; }
  start(t) { this.started = true; this.startTime = t; }
  stop(t) { this.stopped = true; this.stopTime = t; }
}
class MockFilter extends MockNode {
  constructor() { super('biquad'); this.frequency = new MockParam(350); this.Q = new MockParam(1); this.type = 'lowpass'; }
}
class MockBufSrc extends MockNode {
  constructor() { super('bufsource'); this.buffer = null; this.started = false; }
  start(t) { this.started = true; }
  stop(t) { this.stopped = true; }
}
class MockBuffer {
  constructor(ch, len, sr) { this.length = len; this.sampleRate = sr; this.numberOfChannels = ch; this._d = new Float32Array(len); }
  getChannelData() { return this._d; }
}

export class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.sampleRate = 44100;
    this.destination = new MockNode('destination');
    this.nodes = [];
  }
  _mk(n) { this.nodes.push(n); return n; }
  createGain() { return this._mk(new MockGain()); }
  createOscillator() { return this._mk(new MockOsc()); }
  createBiquadFilter() { return this._mk(new MockFilter()); }
  createBufferSource() { return this._mk(new MockBufSrc()); }
  createBuffer(ch, len, sr) { return this._mk(new MockBuffer(ch, len, sr)); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

/* ---------- Mock XMLHttpRequest ---------- */
export class MockXHR {
  static mode = 'ok';             // ok | error | hang | badjson | empty
  static payload = 'prizes: []';  // YAML 文本
  static instances = [];
  constructor() { MockXHR.instances.push(this); this.timeout = 0; this.onload = null; this.ontimeout = null; this.onerror = null; this.onabort = null; this.responseText = ''; this.status = 200; }
  open(m, u, a) { this.method = m; this.url = u; this.async = a; }
  setRequestHeader() {}
  abort() { if (this.onabort) this.onabort(); }
  send() {
    const mode = MockXHR.mode;
    if (mode === 'hang') {
      // 模拟弱网/无响应：只靠 xhr.timeout 兜底
      this._t = setTimeout(() => { if (this.ontimeout) this.ontimeout(); }, this.timeout || 5000);
      return;
    }
    if (mode === 'error') { setTimeout(() => { if (this.onerror) this.onerror(); }, 1); return; }
    if (mode === 'badjson') { setTimeout(() => { this.responseText = 'prizes:\n  - bad: [yaml'; if (this.onload) this.onload(); }, 1); return; }
    if (mode === 'empty') { setTimeout(() => { this.responseText = ''; if (this.onload) this.onload(); }, 1); return; }
    setTimeout(() => { this.responseText = MockXHR.payload; if (this.onload) this.onload(); }, 1);
  }
}

/* ---------- Mock DOM ---------- */
function makeStyle() { return {}; }

export class MockElement {
  constructor(id, tag = 'div') {
    this.id = id; this.tagName = tag.toUpperCase();
    this.textContent = ''; this.innerHTML = ''; this.value = '';
    this.hidden = false; this.checked = true; this.disabled = false;
    this.style = makeStyle();
    this.dataset = {};
    this.children = [];
    this._cls = new Set();
    this._listeners = {};
    this.classList = {
      add: (...c) => c.forEach(x => this._cls.add(x)),
      remove: (...c) => c.forEach(x => this._cls.delete(x)),
      toggle: (c, f) => { const on = f === undefined ? !this._cls.has(c) : !!f; on ? this._cls.add(c) : this._cls.delete(c); return on; },
      contains: c => this._cls.has(c),
    };
    // video/audio 特性
    this.readyState = 4; this.currentTime = 0; this.duration = 10;
    this.paused = true; this.muted = false; this.volume = 1;
    this.src = ''; this.currentSrc = ''; this.onended = null;
    this.playCount = 0;
  }
  addEventListener(t, fn) { (this._listeners[t] ||= []).push(fn); }
  removeEventListener(t, fn) { const a = this._listeners[t]; if (a) this._listeners[t] = a.filter(x => x !== fn); }
  dispatchEvent(ev) { (this._listeners[ev.type] || []).forEach(fn => fn(ev)); return true; }
  setAttribute() {} removeAttribute() {} appendChild(c) { this.children.push(c); return c; } removeChild(c) { return c; }
  load() {} focus() {} blur() {} click() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }; }
  play() { this.playCount++; this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  getContext() { return null; }
}

export class MockDocument {
  /* 页面里真实存在的元素 id（与 index.html 保持一致） */
  static knownIds = new Set([
    'rainGL', 'rainVideoStage', 'rainVideo', 'rainLetterStage', 'letterGL',
    'topbar', 'settingsBtn', 'popMask', 'settingsPop', 'soundToggle',
    'banPenaltyToggle', 'skipVideoToggle', 'forcePenaltyToggle',
  ]);

  constructor() {
    this._els = new Map();
    this.hidden = false; this.readyState = 'complete';
    this._listeners = {};
  }
  /* 只有真实存在的元素才返回 —— 已从 DOM 移除的元素
     （如提示文字 rainHint/letterHint）必须返回 null，
     否则测试会误以为它们还在。 */
  getElementById(id) {
    if (MockDocument.knownIds && !MockDocument.knownIds.has(id)) return null;
    if (!this._els.has(id)) this._els.set(id, new MockElement(id));
    return this._els.get(id);
  }
  createElement(tag) { const e = new MockElement('__new_' + tag, tag); return e; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  addEventListener(t, fn) { (this._listeners[t] ||= []).push(fn); }
  removeEventListener() {}
  dispatchEvent(ev) { (this._listeners[ev.type] || []).forEach(fn => fn(ev)); }
}

/* ---------- 安装全局 ---------- */
export function installBrowserMocks(opts = {}) {
  const doc = new MockDocument();
  globalThis.document = doc;
  globalThis.window = globalThis;
  try { if (!globalThis.navigator) globalThis.navigator = { userAgent: 'node', mediaPlaybackRequiresUserGesture: true }; } catch (e) { /* 只读属性，忽略 */ }
  globalThis.AudioContext = MockAudioContext;
  globalThis.webkitAudioContext = MockAudioContext;
  globalThis.XMLHttpRequest = MockXHR;
  globalThis.requestAnimationFrame = fn => setTimeout(() => fn(Date.now()), 16);
  // 视口尺寸（业务代码会读 innerWidth/innerHeight 判断横竖屏）
  globalThis.innerWidth = 375;
  globalThis.innerHeight = 812;
  globalThis.devicePixelRatio = 2;
  globalThis.screen = { width: 375, height: 812 };
  globalThis.cancelAnimationFrame = id => clearTimeout(id);
  globalThis.addEventListener = globalThis.addEventListener || (() => {});
  globalThis.removeEventListener = globalThis.removeEventListener || (() => {});
  if (!globalThis.performance) globalThis.performance = { now: () => Date.now() };
  if (opts.prizes) {
    // 把奖品数组转成 YAML 文本（MockXHR 现在返回 YAML）
    MockXHR.payload='prizes:\n'+opts.prizes.map(p=>
      `  - name: ${p.name}\n    weight: ${p.weight}\n    stock: ${p.stock!==undefined?p.stock:999}\n    isPenalty: ${!!p.isPenalty}`
    ).join('\n')+'\n';
  }
  return { document: doc, MockXHR };
}

/* ---------- 小工具 ---------- */
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export function withTimeout(promise, ms, tag = 'promise') {
  return Promise.race([
    promise.then(v => ({ settled: true, value: v }), e => ({ settled: true, error: e })),
    new Promise(r => setTimeout(() => r({ settled: false }), ms)),
  ]).then(r => { if (!r.settled) throw new Error(`${tag} 在 ${ms}ms 内未 settle（永久 pending）`); if (r.error) throw r.error; return r.value; });
}
