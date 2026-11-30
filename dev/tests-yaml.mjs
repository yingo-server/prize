/* ============================================================
   dev/tests-yaml.mjs — YAML 奖品表 / 库存权重模型专项测试
   运行：node dev/tests-yaml.mjs
   ============================================================ */
import { installBrowserMocks, MockXHR } from './mock-browser.mjs';
import { group, assert, eq, ok, summary } from './testkit.mjs';

installBrowserMocks();
const { Config, parsePrizeYaml } = await import('../js/core/config.js?v=100');
const { Prize } = await import('../js/core/prize.js?v=100');

const YAML=`# 测试 YAML
prizes:
  - name: 谢谢参与
    weight: 50
    stock: 100
    isPenalty: false
  - name: "5 元红包"
    weight: 25
    stock: 2
    isPenalty: false
  - name: 扣除 5 元权益
    weight: 10
    stock: 1
    isPenalty: true
`;

await group('Y. YAML 解析', async t => {
  await t.test('Y1 解析 3 个奖品，字段正确', () => {
    const list=parsePrizeYaml(YAML);
    eq(list.length,3);
    eq(list[0].name,'谢谢参与');
    eq(list[0].weight,50);
    eq(list[0].stock,100);
    eq(list[0].isPenalty,false);
    eq(list[1].name,'5 元红包');     // 引号被去掉
    eq(list[2].isPenalty,true);
  });
  await t.test('Y2 注释/空行/字段乱序不影响解析', () => {
    const y=`prizes:\n  - isPenalty: true\n    stock: 5\n    name: 罚A # 注释\n    weight: 3\n`;
    const l=parsePrizeYaml(y);
    eq(l.length,1);
    eq(l[0].name,'罚A');
    eq(l[0].weight,3);
    eq(l[0].stock,5);
    eq(l[0].isPenalty,true);
  });
  await t.test('Y3 非法字段被规范化', () => {
    const y=`prizes:\n  - name: X\n    weight: -5\n    stock: -3\n    isPenalty: yes\n`;
    const l=parsePrizeYaml(y);
    ok(l[0].weight>0,'负权重未夹正');
    eq(l[0].stock,0,'负库存未夹到 0');
    eq(l[0].isPenalty,true,'yes 未识别为 true');
  });
});

await group('Z. 库存权重模型', async t => {
  await t.test('Z1 抽中后扣库存', () => {
    Config.prizes=parsePrizeYaml(YAML);
    const before=Config.prizes[0].stock;
    Prize.draw();
    eq(Config.prizes[0].stock<=before,true);
  });
  await t.test('Z2 库存为 0 的奖品不再参与抽奖', () => {
    Config.prizes=[
      {name:'A',weight:100,stock:0,isPenalty:false},
      {name:'B',weight:1,stock:5,isPenalty:false}
    ];
    for(let i=0;i<5;i++) eq(Prize.draw().name,'B');
    eq(Config.prizes[1].stock,0,'B 库存未扣完');
    // 全部耗尽 → 兜底
    eq(Prize.draw().name,'谢谢参与');
  });
  await t.test('Z3 概率 = weight × stock（A 份额 50×100=5000，B 份额 25×2=50）', () => {
    Config.prizes=parsePrizeYaml(YAML);
    const N=20000;
    let a=0,b=0,c=0;
    for(let i=0;i<N;i++){
      // 每次重置库存，测纯概率分布（不测试扣减）
      Config.prizes=parsePrizeYaml(YAML);
      const n=Prize.draw().name;
      if(n==='谢谢参与')a++; else if(n==='5 元红包')b++; else if(n==='扣除 5 元权益')c++;
    }
    // A 份额 5000、B 份额 50、C 份额 10，总 5060
    const pa=a/N,pb=b/N,pc=c/N;
    ok(Math.abs(pa-5000/5060)<0.015,'A 概率 '+pa.toFixed(3)+' 偏离期望 0.988');
    ok(Math.abs(pb-50/5060)<0.008,'B 概率 '+pb.toFixed(3)+' 偏离期望 0.0099');
    ok(Math.abs(pc-10/5060)<0.005,'C 概率 '+pc.toFixed(3)+' 偏离期望 0.0020');
  });
  await t.test('Z4b stock=-1 表示无限库存（不扣减、份额按 weight）', () => {
    Config.prizes=parsePrizeYaml('prizes:\n  - name: INF\n    weight: 30\n    stock: -1\n    isPenalty: false\n  - name: FIN\n    weight: 10\n    stock: 5\n    isPenalty: false');
    const s0=Config.prizes[0].stock;
    let inf=0;
    for(let i=0;i<100;i++){const p=Prize.draw();if(p.name==='INF')inf++;}
    // INF stock 不变、仍参与；由于 weight 30 > 10×5=50 份额，INF 份额=30×?（无限）
    // 无限项存在时只在无限项之间抽 → INF 应 100%
    eq(Config.prizes[0].stock,s0,'无限库存被扣减了');
    eq(inf,100,'存在无限库存项时应只在无限项间抽');
  });
  await t.test('Z4c stock=-1 与有限库存混合：全部无限时按 weight 抽', () => {
    Config.prizes=parsePrizeYaml('prizes:\n  - name: A\n    weight: 80\n    stock: -1\n    isPenalty: false\n  - name: B\n    weight: 20\n    stock: -1\n    isPenalty: false');
    let a=0;
    for(let i=0;i<200;i++){if(Prize.draw().name==='A')a++;}
    ok(a>130&&a<200,'A 概率 '+a/200+' 偏离 0.8');
  });
  await t.test('Z4 排除惩罚后惩罚库存不扣减', () => {
    Config.prizes=parsePrizeYaml(YAML);
    const s=Config.prizes[2].stock;
    for(let i=0;i<100;i++) Prize.draw({banPenalty:true});
    eq(Config.prizes[2].stock,s,'惩罚奖库存被错误扣减');
  });
  await t.test('Z5 tier 三档仍正确', () => {
    Config.prizes=[
      {name:'罚',weight:99,stock:1,isPenalty:true},
      {name:'大',weight:15,stock:1,isPenalty:false},
      {name:'普',weight:16,stock:1,isPenalty:false}
    ];
    // 逐个验证 tier（单独奖池，避免随机性）
    Config.prizes=[{name:'罚',weight:1,stock:1,isPenalty:true}];
    eq(Prize.draw().tier,'penalty');
    Config.prizes=[{name:'大',weight:15,stock:1,isPenalty:false}];
    eq(Prize.draw().tier,'premium');
    Config.prizes=[{name:'普',weight:16,stock:1,isPenalty:false}];
    eq(Prize.draw().tier,'normal');
  });
});

const res=summary();
process.exit(res.fail?1:0);
