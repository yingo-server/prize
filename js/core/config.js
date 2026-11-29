/* ============================================================
   core/config.js — 配置加载层（唯一职责：奖品表加载与就绪承诺）
   ============================================================ */
const DEFAULT_PRIZES=[
  {name:'谢谢参与',weight:50,isPenalty:false,emoji:'😐'},
  {name:'5 元红包',weight:25,isPenalty:false,emoji:'💰'},
  {name:'10 元红包',weight:15,isPenalty:false,emoji:'💎'},
  {name:'罚款 5 元',weight:10,isPenalty:true,emoji:'💸'}
];

const Config={
  prizes:DEFAULT_PRIZES.map(p=>({...p})),
  ready:false,
  _promise:null,
  /** XHR 加载（minis:// 下 fetch 不可用），失败保持默认。返回 Promise 供时序等待
      Promise 会被缓存复用：多次 load() 返回同一个 Promise，await 即真正等待加载完成 */
  load(){
    if(this._promise) return this._promise;
    this._promise=this._load();
    return this._promise;
  },
  _load(){
    return new Promise(resolve=>{
      try{
        const xhr=new XMLHttpRequest();
        xhr.open('GET','config.json',true);
        xhr.onload=()=>{
          try{
            const d=JSON.parse(xhr.responseText);
            if(Array.isArray(d.奖品)&&d.奖品.length){
              this.prizes=d.奖品.map(p=>({
                name:String(p.name),
                emoji:p.emoji||'🎁',
                weight:Math.max(0.01,Number(p.weight)||1),
                isPenalty:!!p.isPenalty
              }));
            }
            this.ready=true;
            resolve(this.prizes);
          }catch(e){ this.ready=true; resolve(this.prizes); }
        };
        xhr.timeout=5000;   // 弱网下不能永久 pending（否则 tear 流程卡死）
        xhr.ontimeout=xhr.onabort=xhr.onerror=()=>{ this.ready=true; resolve(this.prizes); };
        xhr.send();
      }catch(e){ this.ready=true; resolve(this.prizes); }
    });
  }
};
export {Config};
