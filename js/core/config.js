/* ============================================================
   core/config.js — 配置加载层（唯一职责：从 config.yaml 加载奖品表）
   格式见 config.yaml。minis:// 下 fetch 不可用 → 用 XHR。
   概率 = weight × stock；库存为 0 的奖品不参与抽奖。
   grade 四档：0=惩罚 1=小奖 2=中奖 3=大奖（设置面板按档勾选入池）。
   ============================================================ */

// 档位 → 视觉 tier（走廊灯光/贴图档）。
// plus（翡翠青，中奖档）为第四档，避免「只有紫和红」的色系塌缩。
const TIER_BY_GRADE=['penalty','normal','plus','premium'];

/** 档位归一：显式 grade(0..3) 优先；旧配置没写 grade 时按 isPenalty 推断。
    手工赋值的奖池对象（测试/调试）也走这里，容错 undefined/越界。 */
function gradeOf(p){
  if(Number.isInteger(p.grade)&&p.grade>=0&&p.grade<=3) return p.grade;
  return p.isPenalty?0:1;
}

// 离线兜底奖池（与 config.yaml 的默认值一致）
const DEFAULT_PRIZES=[
  {name:'谢谢参与',weight:50,stock:999,isPenalty:false,grade:1},
  {name:'5 元现金红包',weight:25,stock:20,isPenalty:false,grade:2},
  {name:'10 元现金红包',weight:15,stock:10,isPenalty:false,grade:3},
  {name:'扣除 5 元权益',weight:10,stock:30,isPenalty:true,grade:0}
];

/** 极简 YAML 解析器：只解析 config.yaml 用到的「prizes: 列表 + 5 个字段」结构。
    不引入第三方依赖。支持 # 注释、空行、任意顺序字段、中文值、引号包裹的值。 */
function parsePrizeYaml(text){
  const out=[];
  let cur=null;
  const setField=(obj,k,v)=>{
    if(k==='name') obj.name=v;
    else if(k==='weight') obj.weight=Number(v);
    else if(k==='stock') obj.stock=v==='-1'?-1:Number(v);
    else if(k==='isPenalty') obj.isPenalty=/^(true|1|yes)$/i.test(v);
    else if(k==='grade') obj.grade=Math.max(0,Math.min(3,Number(v)|0));
  };
  for(let raw of String(text).split(/\r?\n/)){
    // 去行尾注释（# 前有空白才算，避免误删值里的 #）
    const line=raw.replace(/\s+#.*$/,'').trim();
    if(!line||line.startsWith('#')||line==='prizes:') continue;
    // 列表项首字段：- key: value（key 可为任意字段，不要求是 name）
    let m=line.match(/^-\s*([\w]+)\s*:\s*(.+)$/);
    if(m){
      if(cur) out.push(cur);
      cur={};
      setField(cur,m[1],unquote(m[2]));
      continue;
    }
    if(!cur) continue;
    // 后续字段：key: value
    m=line.match(/^([\w]+)\s*:\s*(.+)$/);
    if(m) setField(cur,m[1],unquote(m[2]));
  }
  if(cur) out.push(cur);
  // 规范化：name 必填、weight>0、stock：-1=无限，其余非负整数
  return out.filter(p=>p.name&&typeof p.name==='string').map(p=>({
    name:p.name,
    weight:(w=>Number.isFinite(w)&&w>0?Math.min(w,1e12):1)(Number(p.weight)),
    stock:p.stock===-1?-1:Math.max(0,Math.floor(Number(p.stock)||0)),
    isPenalty:!!p.isPenalty,
    grade:gradeOf(p)
  }));
}
function unquote(s){
  s=String(s).trim();
  return /^(['"]).*\1$/.test(s)?s.slice(1,-1):s;
}

const Config={
  prizes:DEFAULT_PRIZES.map(p=>({...p})),
  ready:false,
  _promise:null,
  /** XHR 加载 config.yaml，失败保持默认。
      Promise 缓存复用：多次 load() 返回同一个 Promise。
      URL 带时间戳 cache-buster：静态托管（IIS/nginx）会缓存裸 URL，
      导致改完奖品配置刷新不生效 —— 每次页面加载用新 URL 绕开缓存。 */
  load(){
    if(this._promise) return this._promise;
    this._promise=this._load();
    return this._promise;
  },
  _load(){
    return new Promise(resolve=>{
      try{
        const xhr=new XMLHttpRequest();
        xhr.open('GET','config.yaml?_t='+Date.now(),true);
        xhr.onload=()=>{
          try{
            const list=parsePrizeYaml(xhr.responseText);
            if(list.length) this.prizes=list;
          }catch(e){ /* 解析失败 → 用默认奖池 */ }
          this.ready=true;
          resolve(this.prizes);
        };
        xhr.timeout=5000;
        xhr.ontimeout=xhr.onabort=xhr.onerror=()=>{ this.ready=true; resolve(this.prizes); };
        xhr.send();
      }catch(e){ this.ready=true; resolve(this.prizes); }
    });
  },
  /** 抽出一份奖品（按 weight × stock 计算份额），并扣减库存。
      @param {object} opts
      @param {boolean} [opts.banPenalty] 排除惩罚奖（兼容旧调用：直接传布尔等价 banPenalty）
      @param {boolean[]} [opts.grades] 各档开关（[含惩罚,含小奖,含中奖,含大奖]）
      @returns {object|null} 抽中的奖品副本（含 tier）；库存不足返回 null */
  draw(opts){
    // 兼容旧签名 draw(boolean)
    if(typeof opts==='boolean') opts={banPenalty:opts};
    opts=opts||{};
    const g=opts.grades;
    // grades 缺省 = 全档开放（与旧行为一致）；提供了则按档过滤
    // （grade 与 isPenalty 可能不一致的历史配置：过滤以 grade 为准）
    const pool=this.prizes.filter(p=>(p.stock>0||p.stock===-1)&&(
      g ? !!(g[gradeOf(p)]||0)
        : (!opts.banPenalty||!p.isPenalty)
    ));
    if(!pool.length) return null;
    /* 份额 = weight × stock；stock=-1 表示无限库存。
       无限项不参与 weight×stock 份额（会变负数污染总量），
       规则改为：只要奖池中存在无限项，就只在无限项之间按 weight 抽 ——
       语义是「无限库存的奖品永远可中」，有限库存视为稀缺限定。
       全部为有限库存时按 weight×stock 正常抽。 */
    const infinite=pool.filter(p=>p.stock===-1);
    if(infinite.length){
      const totalW=infinite.reduce((s,p)=>s+p.weight,0);
      let r=Math.random()*totalW;
      for(const p of infinite){
        r-=p.weight;
        if(r<=0) return take(p);
      }
      return take(infinite[infinite.length-1]);
    }
    const shares=pool.map(p=>p.weight*p.stock);
    const total=shares.reduce((a,b)=>a+b,0);
    // 极端配置（weight×stock 超 1.8e308）会让 total=Infinity →
    // Math.random()*Infinity=NaN → 循环穿透到末项，概率 100% 反转且静默。
    // 兜底：非有限 total 直接走安全路径（等权重）。
    if(!Number.isFinite(total)){
      let r2=Math.random()*pool.length|0;
      return take(pool[Math.min(r2,pool.length-1)]);
    }
    let r=Math.random()*total;
    for(let i=0;i<pool.length;i++){
      // shares[i]>0：零份额项（weight=0 注入）不该被 Math.random()===0 命中
      if(shares[i]>0){ r-=shares[i]; if(r<=0) return take(pool[i]); }
    }
    return take(pool[pool.length-1]);
  },
  /** 只从惩罚项里抽（必中惩罚调试用），仍扣库存（-1 无限不扣）。
      无限惩罚项存在时按 weight 在无限项间抽 —— 与 draw() 的 -1 语义一致。 */
  drawPenalty(){
    const pool=this.prizes.filter(p=>(p.stock>0||p.stock===-1)&&p.isPenalty);
    if(!pool.length) return null;
    const infinite=pool.filter(p=>p.stock===-1);
    if(infinite.length){
      const totalW=infinite.reduce((s,p)=>s+p.weight,0);
      let r=Math.random()*totalW;
      for(const p of infinite){
        r-=p.weight;
        if(r<=0) return take(p);
      }
      return take(infinite[infinite.length-1]);
    }
    const shares=pool.map(p=>p.weight*p.stock);
    const total=shares.reduce((a,b)=>a+b,0);
    if(!Number.isFinite(total)){
      const r2=Math.random()*pool.length|0;
      return take(pool[Math.min(r2,pool.length-1)]);
    }
    let r=Math.random()*total;
    for(let i=0;i<pool.length;i++){
      if(shares[i]>0){ r-=shares[i]; if(r<=0) return take(pool[i]); }
    }
    return take(pool[pool.length-1]);
  }
};
/** 扣库存并返回奖品副本（不改原奖池对象） */
function take(p){
  if(p.stock!==-1) p.stock-=1;   // -1 = 无限库存，不扣减
  const tier=TIER_BY_GRADE[gradeOf(p)]||'normal';
  return {...p,tier};
}
export {Config,parsePrizeYaml,gradeOf};
