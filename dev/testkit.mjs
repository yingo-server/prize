/* ============================================================
   dev/testkit.mjs — 零依赖测试框架（自研）
   用法：await group('名称', async t => { await t.test('用例名', () => {...}); });
   ============================================================ */

export const state = { groups: [], current: null };
let failures = [];

export async function group(name, fn) {
  const g = { name, cases: [] };
  state.groups.push(g);
  state.current = g;
  console.log(`\n\x1b[1m${name}\x1b[0m`);
  await fn(makeTester(g));
  state.current = null;
}

function makeTester(g) {
  return {
    async test(name, fn) {
      const started = Date.now();
      try {
        await fn();
        g.cases.push({ name, ok: true, ms: Date.now() - started });
        console.log(`  \x1b[32mPASS\x1b[0m  ${name}  (${Date.now() - started}ms)`);
      } catch (e) {
        failures.push({ group: g.name, name, err: (e && e.message) || String(e), stack: (e && e.stack) || '' });
        g.cases.push({ name, ok: false, ms: Date.now() - started, err: (e && e.message) || String(e) });
        console.log(`  \x1b[31mFAIL\x1b[0m  ${name}\n        ${(e && e.message) || e}`);
      }
    },
  };
}

export function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
export function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error(`${msg ? msg + ' — ' : ''}期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}
export function near(actual, expected, tol, msg) {
  if (Math.abs(actual - expected) > tol) throw new Error(`${msg ? msg + ' — ' : ''}期望 ≈${expected}±${tol}，实际 ${actual}`);
}
export function ok(v, msg) { assert(!!v, msg); }

export function summary() {
  const total = state.groups.reduce((s, g) => s + g.cases.length, 0);
  const pass = state.groups.reduce((s, g) => s + g.cases.filter(c => c.ok).length, 0);
  const fail = total - pass;
  console.log('\n' + '='.repeat(56));
  console.log(`总计 ${total}  用例 |  \x1b[32mPASS ${pass}\x1b[0m  |  ${fail ? '\x1b[31m' : ''}FAIL ${fail}\x1b[0m`);
  console.log('='.repeat(56));
  if (failures.length) {
    console.log('\n失败明细：');
    failures.forEach((f, i) => console.log(`  ${i + 1}. [${f.group}] ${f.name}\n     ${f.err}`));
  }
  return { total, pass, fail, failures };
}
