/* ============================================================
   dev/tests.mjs — 红包雨 H5 自动化回归测试（纯逻辑层，Node 直跑）
   运行：node dev/tests.mjs
   覆盖：core/prize.js、core/config.js、core/sfx.js、state/machine.js、state/actions.js
   ============================================================ */
import { installBrowserMocks, MockXHR, MockAudioContext, sleep, withTimeout } from './mock-browser.mjs';
import { group, assert, eq, ok, summary } from './testkit.mjs';

/* ---------- 1. 装 mock（必须在 import 业务模块之前） ---------- */
const REAL_PRIZES = [
  { name: '谢谢参与', weight: 50, stock: 999, isPenalty: false },
  { name: '5 元现金红包', weight: 25, stock: 20, isPenalty: false },
  { name: '10 元现金红包', weight: 15, stock: 10, isPenalty: false },
  { name: '扣除 5 元权益', weight: 10, stock: 30, isPenalty: true },
];
installBrowserMocks({ prizes: REAL_PRIZES });

/* ---------- 2. 动态 import 业务模块（?v=100 与业务内部引用保持同一 URL → 同一实例） ---------- */
const { Config, parsePrizeYaml } = await import('../js/core/config.js?v=100');
const { Prize } = await import('../js/core/prize.js?v=100');
const { SFX } = await import('../js/core/sfx.js?v=100');
const { Machine, STATES } = await import('../js/state/machine.js?v=100');
const { Actions } = await import('../js/state/actions.js?v=100');

/* ============================================================
   A. 模块装载 / 单例性
   ============================================================ */
await group('A. 模块装载与单例一致性', async t => {
  await t.test('A1 prize.js 与测试共享同一个 Config 实例（?v=100 缓存键一致）', () => {
    assert(Config && Prize && SFX && Machine && Actions, '模块导出缺失');
    assert(typeof Prize.draw === 'function', 'Prize.draw 缺失');
    assert(typeof Config.load === 'function', 'Config.load 缺失');
  });
  await t.test('A2 STATES 包含全部状态键', () => {
    for (const k of ['rain', 'focus', 'tearing', 'video', 'walk', 'letter']) {
      assert(STATES[k] && typeof STATES[k].enter === 'function', '缺少状态 ' + k);
    }
  });
});

/* ============================================================
   B. 定奖逻辑 prize.js
   ============================================================ */
const savePrizes = () => Config.prizes.map(p => ({ ...p }));
const restorePrizes = s => { Config.prizes = s.map(p => ({ ...p })); };
/** 临时替换奖池，测试结束后无论成败都还原 */
function withPool(pool, fn) {
  const bak = savePrizes();
  try { Config.prizes = pool.map(p => ({ stock: 999, ...p })); return fn(); }
  finally { restorePrizes(bak); }
}

await group('B. 定奖逻辑 core/prize.js', async t => {
  await t.test('B1 switched=true 时 100 次抽样 0 次惩罚', () => {
    let penalty = 0;
    for (let i = 0; i < 100; i++) {
      const p = Prize.draw({ switched: true });
      if (p.isPenalty) penalty++;
    }
    eq(penalty, 0, '切换后出现 ' + penalty + ' 次惩罚');
  });
  await t.test('B2 switched=true 时抽到的奖品全部来自非惩罚池', () => {
    const okNames = new Set(Config.prizes.filter(p => !p.isPenalty).map(p => p.name));
    for (let i = 0; i < 200; i++) {
      const p = Prize.draw({ switched: true });
      ok(okNames.has(p.name), '抽到池外奖品 ' + p.name);
      eq(p.isPenalty, false);
    }
  });
  await t.test('B3 banPenalty=true 时 0 次惩罚', () => {
    let penalty = 0;
    for (let i = 0; i < 200; i++) if (Prize.draw({ banPenalty: true }).isPenalty) penalty++;
    eq(penalty, 0, 'banPenalty 仍出现 ' + penalty + ' 次惩罚');
  });
  await t.test('B4 switched=false 时惩罚能正常出现且概率合理', () => {
    let penalty = 0;
    const N = 1000;
    for (let i = 0; i < N; i++) if (Prize.draw({ switched: false }).isPenalty) penalty++;
    ok(penalty > 0, '1000 次抽样未出现任何惩罚（惩罚被误屏蔽）');
    const ratio = penalty / N;
    ok(ratio > 0.02 && ratio < 0.25, '惩罚概率 ' + ratio.toFixed(3) + ' 偏离期望 ~0.10');
  });
  await t.test('B5 空奖池（全是 isPenalty）时 fallback 必须返回非惩罚', () => {
    withPool([
      { name: '罚 A', weight: 10, isPenalty: true, emoji: 'X' },
      { name: '罚 B', weight: 5, isPenalty: true, emoji: 'X' },
    ], () => {
      // switched=true → 惩罚被过滤 → 奖池为空 → 必须走 fallback（非惩罚）
      const a = Prize.draw({ switched: true });
      eq(a.isPenalty, false, 'fallback 返回了惩罚项');
      ok(a.name && a.name.length > 0, 'fallback 缺 name');
      // banPenalty=true → 同理走 fallback
      const b = Prize.draw({ banPenalty: true });
      eq(b.isPenalty, false, 'banPenalty 路径 fallback 返回了惩罚项');
    });
  });
  await t.test('B5b switched=false 且奖池全是惩罚项 → 当前行为返回惩罚项（规格歧义，见报告）', () => {
    withPool([{ name: '罚 A', weight: 10, isPenalty: true, emoji: 'X' }], () => {
      const r = Prize.draw({ switched: false });
      eq(r.isPenalty, true, '未切换 + 全惩罚奖池：当前实现返回惩罚项');
    });
  });
  await t.test('B6 fallback 兜底奖 tier 为 normal', () => {
    withPool([{ name: '罚 A', weight: 10, isPenalty: true, emoji: 'X' }], () => {
      eq(Prize.draw({ switched: true }).tier, 'normal');
    });
  });
  await t.test('B7 tier 判定：非惩罚且 weight<=15 → premium', () => {
    withPool([{ name: '10元', weight: 15, isPenalty: false, emoji: 'X' }], () => {
      eq(Prize.draw({}).tier, 'premium', 'weight=15 应为 premium');
    });
    withPool([{ name: '16元', weight: 16, isPenalty: false, emoji: 'X' }], () => {
      eq(Prize.draw({}).tier, 'normal', 'weight=16 应为 normal');
    });
    withPool([{ name: '1元', weight: 1, isPenalty: false, emoji: 'X' }], () => {
      eq(Prize.draw({}).tier, 'premium', 'weight=1 应为 premium');
    });
    withPool([{ name: '15元', weight: 15.0001, isPenalty: false, emoji: 'X' }], () => {
      eq(Prize.draw({}).tier, 'normal', 'weight=15.0001 应为 normal');
    });
  });
  await t.test('B8 惩罚项 tier 为 penalty（触发惩罚灯光与倒放）', () => {
    withPool([{ name: '罚 A', weight: 3, isPenalty: true, emoji: 'X' }], () => {
      eq(Prize.draw({}).tier, 'penalty');
      eq(Prize.draw({}).isPenalty, true);
    });
  });
  await t.test('B9 抽奖不污染奖池原始对象（不写入 tier）', () => {
    Prize.draw({});
    Config.prizes.forEach(p => assert(p.tier === undefined, '奖池项 ' + p.name + ' 被写入了 tier'));
  });
  await t.test('B10 权重分布合理（按 weight×stock 份额计算）', () => {
    // 用足够大的库存避免抽样过程中耗尽（库存模型下抽中会扣库存）
    withPool([
      { name: '谢谢参与', weight: 50, stock: 100000, isPenalty: false },
      { name: '10 元现金红包', weight: 15, stock: 100000, isPenalty: false },
      { name: '扣除 5 元权益', weight: 10, stock: 100000, isPenalty: true },
    ], () => {
    const c = {};
    const N = 3000;
    for (let i = 0; i < N; i++) { const n = Prize.draw({}).name; c[n] = (c[n] || 0) + 1; }
    ok((c['10 元现金红包'] || 0) > 0, '10 元现金红包从未出现');
    ok((c['10 元现金红包'] || 0) / N < 0.25, '10 元现金红包出现率 ' + ((c['10 元现金红包'] || 0) / N).toFixed(3) + ' 偏高');
    ok((c['谢谢参与'] || 0) / N > 0.35, '谢谢参与出现率异常低');
    ok((c['扣除 5 元权益'] || 0) / N > 0.05, '惩罚项出现率异常低');
    });
  });
  await t.test('B11 draw() 无参数调用不崩，且返回结构完整', () => {
    const p = Prize.draw();
    ok(p && typeof p.name === 'string', '缺 name');
    ok(typeof p.isPenalty === 'boolean', '缺 isPenalty');
    ok(typeof p.tier === 'string', '缺 tier');
  });
});

/* ============================================================
   C. 配置加载 config.js
   ============================================================ */
await group('C. 配置加载 core/config.js', async t => {
  await t.test('C1 Config.load() 两次调用返回同一个 Promise（缓存生效）', () => {
    const p1 = Config.load();
    const p2 = Config.load();
    eq(p1, p2, '两次 load() 返回了不同 Promise');
  });
  await t.test('C2 settle 之后再次 load() 仍复用同一个 Promise', async () => {
    await Config.load();
    eq(Config.load(), Config._promise, 'settle 之后 load() 未复用缓存');
  });
  await t.test('C3 Promise 一定会 settle（不会永久 pending）', async () => {
    await withTimeout(Config.load(), 1000, 'Config.load()');
  });
  await t.test('C4 加载成功后奖池来自 config.yaml 且 ready=true', async () => {
    await Config.load();
    eq(Config.ready, true, 'Config.ready 未置位');
    ok(/^config\.yaml\?_t=\d+$/.test(MockXHR.instances[0].url || ''),
      'config.yaml 请求缺时间戳 cache-buster: ' + (MockXHR.instances[0] && MockXHR.instances[0].url));
    eq(Config.prizes.length, REAL_PRIZES.length);
    eq(Config.prizes[1].name, '5 元现金红包');
    eq(Config.prizes[3].isPenalty, true);
  });
  await t.test('C5 加载失败（XHR error）时回退默认奖池', async () => {
    const M = await import('../js/core/config.js?fresh=fail');
    MockXHR.mode = 'error';
    await withTimeout(M.Config.load(), 1000, 'Config.load() [error]');
    MockXHR.mode = 'ok';
    eq(M.Config.ready, true);
    eq(M.Config.prizes.length, 4);
    eq(M.Config.prizes[0].name, '谢谢参与');
    eq(M.Config.prizes[3].isPenalty, true);
  });
  await t.test('C6 加载失败（XHR 构造抛异常）时回退默认奖池', async () => {
    const M = await import('../js/core/config.js?fresh=throw');
    const Orig = globalThis.XMLHttpRequest;
    globalThis.XMLHttpRequest = function () { throw new Error('boom'); };
    await withTimeout(M.Config.load(), 1000, 'Config.load() [throw]');
    globalThis.XMLHttpRequest = Orig;
    eq(M.Config.prizes.length, 4);
    eq(M.Config.ready, true);
  });
  await t.test('C7 JSON 解析失败时回退默认奖池且不抛错', async () => {
    const M = await import('../js/core/config.js?fresh=badjson');
    MockXHR.mode = 'badjson';
    await withTimeout(M.Config.load(), 1000, 'Config.load() [badjson]');
    MockXHR.mode = 'ok';
    eq(M.Config.prizes.length, 4);
    eq(M.Config.ready, true);
  });
  await t.test('C8 弱网挂起时靠 xhr.timeout 兜底 settle（不永久 pending）', async () => {
    const M = await import('../js/core/config.js?fresh=hang');
    MockXHR.mode = 'hang';
    const t0 = Date.now();
    await withTimeout(M.Config.load(), 8000, 'Config.load() [hang]');
    const dt = Date.now() - t0;
    MockXHR.mode = 'ok';
    ok(dt >= 4000 && dt <= 7000, '兜底耗时 ' + dt + 'ms 不在预期 5000ms 附近');
    eq(M.Config.ready, true);
  });
  await t.test('C9 奖池字段被规范化（weight>=0.01 / isPenalty 布尔）', async () => {
    const M = await import('../js/core/config.js?fresh=norm');
    MockXHR.payload = 'prizes:\n  - name: X\n    weight: -5\n    stock: 10\n    isPenalty: false\n  - name: Y\n    weight: abc\n    stock: 10\n    isPenalty: false';
    MockXHR.mode = 'ok';
    await withTimeout(M.Config.load(), 1000, 'Config.load() [norm]');
    installBrowserMocks({ prizes: REAL_PRIZES });
    ok(M.Config.prizes[0].weight>0, '负权重未被夹到正数');
    ok(M.Config.prizes[1].weight>0, '非法权重未回落到正数');
    eq(M.Config.prizes[0].isPenalty, false);
  });
  await t.test('C10 不同实例互不共享缓存（隔离性）', async () => {
    const A = await import('../js/core/config.js?fresh=iso1');
    const B = await import('../js/core/config.js?fresh=iso2');
    await A.Config.load();
    ok(A.Config !== B.Config, '两个实例是同一个对象');
    eq(B.Config.ready, false, 'B 实例不应受 A 影响');
  });
});

/* ============================================================
   D. 音效层 sfx.js（最小 AudioContext mock）
   ============================================================ */
await group('D. 音效层 core/sfx.js', async t => {
  await t.test('D1 AudioContext 可创建并处于 running', () => {
    SFX._ac = null; SFX._bus = null; SFX._master = null; SFX._muteBus = null;
    const ac = SFX.ac();
    ok(ac instanceof MockAudioContext, 'AudioContext 未创建');
    eq(ac.state, 'running');
  });
  await t.test('D2 tone() 生成振荡器且不抛错', () => {
    const ac = SFX.ac();
    const n0 = ac.nodes.length;
    SFX.tone(440, null, 0.1, 0.2);
    ok(ac.nodes.length > n0, '未创建任何节点');
  });
  await t.test('D3 带滑音的 tone() 不抛错', () => {
    SFX.tone(320, 80, 0.14, 0.22);
  });
  await t.test('D4 noise() 生成缓冲且不抛错', () => {
    const ac = SFX.ac();
    const n0 = ac.nodes.length;
    SFX.noise(0.25, 0.5, 'highpass', 1200);
    ok(ac.nodes.length > n0, 'noise 未创建节点');
  });
  await t.test('D5 所有具体音效均可安全调用', () => {
    SFX.click(); SFX.pop(); SFX.whoosh(); SFX.roar(); SFX.buzz(); SFX.snap(); SFX.arrive(); SFX.step(0.2);
  });
  await t.test('D6 setAmbientGain(0) 被夹到下限 0.02（避免 RangeError）', () => {
    SFX.setAmbientGain(0);
    ok(SFX._ambGain >= 0.02, '_ambGain=' + SFX._ambGain + '，应 >= 0.02');
    SFX.setAmbientGain(1);
  });
  await t.test('D7 setAmbientGain(>1) 被夹到上限 1', () => {
    SFX.setAmbientGain(5);
    eq(SFX._ambGain, 1);
    SFX.setAmbientGain(1);
  });
  await t.test('D8 setAmbientSpeed 被夹在 [0.05,1]', () => {
    SFX.setAmbientSpeed(0); ok(SFX._ambSpeed >= 0.05, 'speed=' + SFX._ambSpeed);
    SFX.setAmbientSpeed(9); eq(SFX._ambSpeed, 1);
    SFX.setAmbientSpeed(0.4);
  });
  await t.test('D9 muted() 与 soundToggle.checked 同步', () => {
    const tg = document.getElementById('soundToggle');
    tg.checked = true; eq(SFX.muted(), false);
    tg.checked = false; eq(SFX.muted(), true);
    tg.checked = true;
  });
  await t.test('D10 静音时 tone() 不产生任何节点', () => {
    const tg = document.getElementById('soundToggle');
    tg.checked = false;
    const ac = SFX.ac();
    const n0 = ac.nodes.length;
    SFX.tone(440, null, 0.1, 0.2);
    eq(ac.nodes.length, n0, '静音状态下仍创建了节点');
    tg.checked = true;
  });
  await t.test('D11 setMuted 作用在总线增益上', () => {
    const bus = SFX.bus();
    SFX.setMuted(true);
    ok(bus.gain.events.some(e => e[0] === 'target' && e[1] === 0), '静音未把总线增益拉到 0');
    SFX.setMuted(false);
    ok(bus.gain.events.some(e => e[0] === 'target' && e[1] === 1), '取消静音未恢复增益');
  });
  await t.test('D12 startAmbient/stopAmbient 生命周期正确', async () => {
    SFX.stopAmbient();
    SFX.startAmbient();
    ok(SFX._ambTimer !== null, 'ambient 未启动');
    await sleep(120);
    SFX.stopAmbient();
    eq(SFX._ambTimer, null, 'ambient 未停止');
  });
  await t.test('D13 静音状态下 ambient 不崩且可启停', async () => {
    const tg = document.getElementById('soundToggle');
    tg.checked = false;
    SFX.stopAmbient();
    SFX.startAmbient();
    await sleep(80);
    SFX.stopAmbient();
    tg.checked = true;
    eq(SFX._ambTimer, null);
  });
  await t.test('D14 duck 分支（ambient 音）不抛 RangeError', () => {
    SFX.setAmbientGain(0.12);
    SFX.tone(261.63, null, 0.55, 0.3, 'triangle', 0, 0.12);
    SFX.setAmbientGain(1);
  });
  await t.test('D15 无 AudioContext 的环境（不支持 WebAudio）不崩', () => {
    const Orig = globalThis.AudioContext;
    globalThis.AudioContext = undefined; globalThis.webkitAudioContext = undefined;
    SFX._ac = null; SFX._bus = null; SFX._muteBus = null;
    try {
      SFX.click(); SFX.pop(); SFX.noise(0.1, 0.2, 'highpass', 1000);
      SFX.setMuted(true); SFX.startAmbient(); SFX.stopAmbient();
    } finally {
      globalThis.AudioContext = Orig; globalThis.webkitAudioContext = Orig;
      SFX._ac = null; SFX._bus = null; SFX._muteBus = null;
    }
  });
});

/* ============================================================
   E. 状态机 state/machine.js（DOM mock）
   ============================================================ */
function makeHost() {
  const host = {
    phase: 'rain', prize: null, switchCount: 0, banPenalty: false,
    onPhase: null, _tearTimer: null,
    rain: {
      switchCount: 0, focusing: false, picked: null, focusT: 0,
      camera: { position: { z: 7 }, lookAt() { } },
      start() { host._rainStarted = (host._rainStarted || 0) + 1; },
      stop() { host._rainStopped = (host._rainStopped || 0) + 1; },
      _buildRain() { host._built = (host._built || 0) + 1; },
      pick() { return this._pickResult === undefined ? null : this._pickResult; },
    },
    letter: {
      walkDone: false, walking: false, walkT: 0, spotT: 0, spotDone: false, _snapped: false,
      camEnd: {}, camera: { position: { copy() { } }, lookAt() { } },
      spot: { intensity: 0 }, spotTarget: { position: {} },
      setPrize(n, e, t) { host._letterPrize = { n, e, t }; },
      show() { host._letterShown = (host._letterShown || 0) + 1; },
      hide() { host._letterHidden = (host._letterHidden || 0) + 1; },
      startWalk() { host._walkStarted = (host._walkStarted || 0) + 1; },
    },
    tearCalls: 0,
    tear() {
      host.tearCalls++;
      host.machine.transition('tearing');
    },
    _waitWalkDone() { host._waitWalkDoneCalled = (host._waitWalkDoneCalled || 0) + 1; },
  };
  host.machine = new Machine(host);
  return host;
}

await group('E. 状态机 state/machine.js', async t => {
  await t.test('E1 全部状态都能进入并离开（rain→focus→tearing→video→walk→letter）', () => {
    const h = makeHost();
    h.prize = { name: '10 元红包', emoji: 'X', tier: 'premium' };
    const seen = [];
    h.onPhase = p => seen.push(p);
    for (const p of ['focus', 'tearing', 'video', 'walk', 'letter']) h.machine.transition(p);
    eq(h.phase, 'letter', '最终状态不是 letter');
    eq(seen.join(','), 'focus,tearing,video,walk,letter');
  });
  await t.test('E2 状态切换时 host.phase 与 machine.phase 始终同步（单一真相源）', () => {
    const h = makeHost();
    h.machine.transition('focus');
    eq(h.phase, h.machine.phase);
    h.machine.transition('tearing');
    eq(h.phase, h.machine.phase);
  });
  await t.test('E3 transition 到同一目标不会重复执行 enter', () => {
    const h = makeHost();
    const orig = STATES.focus.enter;
    let count = 0;
    STATES.focus.enter = (m, p) => { count++; return orig(m, p); };
    h.machine.transition('focus');
    h.machine.transition('focus');
    h.machine.transition('focus');
    STATES.focus.enter = orig;
    eq(count, 1, 'enter 被执行了 ' + count + ' 次');
  });
  // 超时时长是产品决策（当前 8s），测试不应硬编码 ——
  // 动态捕获 armTearTimer 的 ms，避免产品调整时误报。
  const discoverTimeoutMs = async () => {
    const h = makeHost();
    let captured = null;
    const orig = Actions.armTearTimer;
    Actions.armTearTimer = (ms, host) => { captured = ms; return orig(ms, host); };
    h.machine.transition('focus');
    Actions.armTearTimer = orig;
    clearTimeout(h._tearTimer);
    clearInterval(h._countTimer);
    return captured || 8000;
  };
  const TIMEOUT_MS = await discoverTimeoutMs();
  await t.test(`E4 focus 态 ${TIMEOUT_MS}ms 超时 → 走 tear（定奖）而不是直接跳 video`, async () => {
    const h = makeHost();
    h.machine.transition('focus');
    eq(h.phase, 'focus');
    await sleep(TIMEOUT_MS + 400);
    eq(h.tearCalls, 1, '超时未调用 tear');
    eq(h.phase, 'tearing', '超时后未进入 tearing（定奖）');
    assert(h.phase !== 'video', '超时后直接跳到了 video（跳过了定奖）');
  });
  await t.test('E5 已离开 focus 态后超时定时器不再触发 tear', async () => {
    const h = makeHost();
    h.machine.transition('focus');
    await sleep(50);
    h.machine.transition('tearing');
    await sleep(TIMEOUT_MS + 400);
    eq(h.tearCalls, 0, '离开 focus 后仍触发了 tear');
  });
  await t.test('E6 video 态 enter 不抛错且设置了播放与音量', () => {
    const h = makeHost();
    h.machine.transition('video');
    const v = document.getElementById('rainVideo');
    eq(v.muted, false, '视频被静音');
    eq(v.volume, 1);
    eq(document.getElementById('rainVideoStage').style.display, 'block');
  });
  await t.test('E7 walk 态 enter 把奖品信息传给证书层', () => {
    const h = makeHost();
    h.prize = { name: '10 元红包', emoji: 'X', tier: 'premium' };
    h.machine.transition('walk');
    ok(h._letterPrize, '证书层未收到奖品');
    eq(h._letterPrize.n, '10 元红包');
    eq(h._letterPrize.t, 'premium');
    eq(h._letterShown, 1);
  });
  await t.test('E8 rain 态 enter 复位 UI 提示与各舞台', () => {
    const h = makeHost();
    h.machine.transition('focus');           // 先离开 rain（rain→rain 会被守卫忽略）
    h.machine.transition('rain');
    ok(!document.getElementById('rainHint'), '提示文字元素应已移除');
    eq(document.getElementById('rainVideoStage').style.display, 'none');
    eq(document.getElementById('rainLetterStage').style.display, 'none');
    eq(document.getElementById('rainGL').style.display, '');
  });
  await t.test('E9 未知状态转移不崩且 phase 被更新', () => {
    const h = makeHost();
    h.machine.transition('nonexistent');
    eq(h.phase, 'nonexistent');
  });
  await t.test('E10 离开 video 时视频被暂停（避免走廊段视频原声打架）', () => {
    const h = makeHost();
    h.prize = { name: 'X', emoji: 'X', tier: 'normal' };
    const v = document.getElementById('rainVideo');
    h.machine.transition('video');
    v.paused = false;
    h.machine.transition('walk');
    eq(v.paused, true, '离开 video 后视频仍在播放');
    eq(v.onended, null, 'onended 未清理');
  });
});

/* ============================================================
   F. 动作层 state/actions.js（定奖链路）
   ============================================================ */
await group('F. 动作层 state/actions.js（定奖链路）', async t => {
  await t.test('F1 rain 态点中红包 → 进入 focus', () => {
    const h = makeHost();
    h.rain._pickResult = 'picked';
    Actions.pickEnvelope(h, 1, 1);
    eq(h.phase, 'focus');
    clearTimeout(h._tearTimer);
  });
  await t.test('F2 focus 态点空 → 保持 focus（不撕开）并重置 3.5s 定时器', () => {
    const h = makeHost();
    h.rain._pickResult = null;
    h.machine.transition('focus');
    Actions.pickEnvelope(h, 1, 1);
    eq(h.phase, 'focus');
    ok(!document.getElementById('rainHint'), '提示文字元素应已移除');
    clearTimeout(h._tearTimer);
  });
  await t.test('F3 focus 态点其他红包（switch）→ 保持 focus', () => {
    const h = makeHost();
    h.rain._pickResult = 'switch';
    h.machine.transition('focus');
    Actions.pickEnvelope(h, 1, 1);
    eq(h.phase, 'focus');
    clearTimeout(h._tearTimer);
  });
  await t.test('F4 focus 态点原红包（picked）→ 进入 tearing 并完成定奖', async () => {
    const h = makeHost();
    h.rain._pickResult = 'picked';
    h.machine.transition('focus');
    Actions.pickEnvelope(h, 1, 1);
    await sleep(80);
    eq(h.phase, 'tearing');
    ok(h.prize, '未定奖');
    // 手动确认拆开 = 用户同意赌局，惩罚项仍可能抽到（weight 10/100 ≈ 10%）。
    // 不能断言 isPenalty===false —— 那会让测试有 10% 概率 flaky。
    // 后门语义由 F5（switchCount>0 必非惩罚）覆盖。
    eq(typeof h.prize.isPenalty, 'boolean');
    ok(h.prize.name && h.prize.tier, '奖品缺少 name/tier');
  });
  await t.test('F5 tear() 在 switchCount>0 时必定抽到非惩罚（切换后门生效）', async () => {
    const h = makeHost();
    h.rain.switchCount = 1;
    h.machine.transition('focus');
    await Actions.tear(h);
    ok(h.prize, '未定奖');
    eq(h.prize.isPenalty, false, '切换后仍抽到惩罚项');
  });
  await t.test('F6 tear() 结束后 350ms 进入 video 态', async () => {
    const h = makeHost();
    h.machine.transition('focus');
    await Actions.tear(h);
    eq(h.phase, 'tearing');
    await sleep(430);
    eq(h.phase, 'video');
  });
  await t.test('F7 非 focus 态调用 tear() 是 no-op', async () => {
    const h = makeHost();
    const before = h.phase;
    await Actions.tear(h);
    eq(h.phase, before);
    eq(h.prize, null);
  });
  await t.test('F8 tear() 具备幂等保护（_tearing）', async () => {
    const h = makeHost();
    h.machine.transition('focus');
    await Promise.all([Actions.tear(h), Actions.tear(h)]);
    eq(h.phase, 'tearing');
  });
  await t.test('F9 restart() 复位状态、奖品与切换计数', () => {
    const h = makeHost();
    h.prize = { name: 'X', emoji: 'X', tier: 'normal' };
    h.switchCount = 3;
    h._tearing = true;
    h.machine.transition('focus');
    Actions.restart(h);
    eq(h.phase, 'rain');
    eq(h.prize, null);
    eq(h.switchCount, 0);
    eq(h._tearing, false);
    eq(h.rain.switchCount, 0);
    ok(!document.getElementById('rainHint'), '提示文字元素应已移除');
  });
  await t.test('F10 tear() 会把 prize 交给证书层（auto 撕开排除惩罚 → tier 稳定）', async () => {
    const h = makeHost();
    h.machine.transition('focus');
    // auto=true 排除惩罚项 → tier 只可能是 premium/normal，无随机 flaky
    await Actions.tear(h, { auto: true });
    ok(h.prize && h.prize.name, 'prize 未生成');
    ok(['premium', 'normal'].indexOf(h.prize.tier) >= 0, 'tier 非法: ' + h.prize.tier);
  });
});

/* ============================================================
   收尾
   ============================================================ */
SFX.stopAmbient();
const res = summary();
process.exit(res.fail ? 1 : 0);
