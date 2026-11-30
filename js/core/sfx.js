/* ============================================================
   core/sfx.js — 音效层（唯一职责：所有声音的合成与生命周期）
   总线架构：master(静音开关) → bus(duck 侧链) → destination
   环境乐：绝对时间校准的节奏调度，速度联动 interval+音量
   ============================================================ */
const SFX={
  _ac:null,_bus:null,_master:null,_muteBus:null,
  _ambTimer:null,_ambStep:0,_ambSpeed:0.3,_ambNext:0,_ambGain:1,

  ac(){
    if(!this._ac){
      const A=window.AudioContext||window.webkitAudioContext;
      if(A) this._ac=new A();
    }
    if(this._ac&&this._ac.state!=='running'){
      const p=this._ac.resume();
      if(p&&p.catch) p.catch(()=>{});
    }
    return this._ac;
  },
  bus(){
    if(!this._bus){
      const ac=this.ac(); if(!ac) return null;
      this._bus=ac.createGain();
      this._bus.gain.value=0.85;
      this._bus.connect(ac.destination);
      this._muteBus=ac.createGain();
      this._muteBus.gain.value=1;
      this._muteBus.connect(this._bus);
    }
    return this._muteBus;
  },
  /** 静音开关：立即生效于总线（正在播的也会停） */
  setMuted(m){
    const b=this.bus(); if(!b) return;
    const ac=this.ac(); if(!ac) return;
    b.gain.setTargetAtTime(m?0:1,ac.currentTime,0.03);
  },
  muted(){ const s=document.getElementById('soundToggle'); return !!(s&&!s.checked); },

  tone(freq,fEnd,dur,vol,type='sine',when=0,duck=1){
    if(this.muted()) return;
    const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime+when;
    const o=ac.createOscillator(),g=ac.createGain();
    o.type=type; o.frequency.setValueAtTime(freq,t);
    if(fEnd) o.frequency.exponentialRampToValueAtTime(fEnd,t+dur);
    // 内层包络（音量）
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(Math.max(vol,0.001),t+0.02);
    g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o.connect(g);
    if(duck!==1){
      // 外层 duck 节点：常量增益（不随时间变化），
      // 音量跳变由调用方在下一条音符上体现（避免同一音内突变）
      const dg=ac.createGain();
      dg.gain.setValueAtTime(Math.max(duck,0.001),t);
      g.connect(dg); dg.connect(this.bus());
    }else{
      g.connect(this.bus());
    }
    o.start(t); o.stop(t+dur+0.05);
  },
  noise(dur,vol,filterType,freq,q=1){
    if(this.muted()) return;
    const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime;
    const buf=ac.createBuffer(1,ac.sampleRate*dur|0,ac.sampleRate);
    const d=buf.getChannelData(0);
    for(let i=0;i<d.length;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3);
    const s=ac.createBufferSource(); s.buffer=buf;
    const f=ac.createBiquadFilter(); f.type=filterType; f.frequency.value=freq; f.Q.value=q;
    const g=ac.createGain(); g.gain.value=vol;
    s.connect(f); f.connect(g); g.connect(this.bus()); s.start(t);
  },

  /* ---- 具体音效 ---- */
  click(){ this.tone(500,null,0.05,0.15,'square'); },
  pop(){ this.tone(320,80,0.14,0.22); },
  whoosh(){ // 切换红包破空声
    if(this.muted()) return; const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime,dur=0.6;
    const len=ac.sampleRate*dur|0,buf=ac.createBuffer(1,len,ac.sampleRate),d=buf.getChannelData(0);
    let last=0; for(let i=0;i<len;i++){ last=last*0.97+(Math.random()*2-1)*0.03; d[i]=last*2.2; }
    const s=ac.createBufferSource(); s.buffer=buf;
    const f=ac.createBiquadFilter(); f.type='bandpass'; f.Q.value=1.4;
    f.frequency.setValueAtTime(300,t);
    f.frequency.exponentialRampToValueAtTime(3200,t+dur);
    const g=ac.createGain();
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(0.22,t+0.12);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    s.connect(f); f.connect(g); g.connect(this.bus()); s.start(t);
  },
  /** 走廊启动轰鸣：含中频层（手机外放 300-1000Hz 可闻） */
  roar(){
    if(this.muted()) return; const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime,dur=1.6;
    const buf=ac.createBuffer(1,ac.sampleRate*dur|0,ac.sampleRate);
    const d=buf.getChannelData(0); let last=0;
    for(let i=0;i<d.length;i++){ const n=Math.random()*2-1; last=last*0.985+n*0.015; d[i]=last*3.2; }
    const src=ac.createBufferSource(); src.buffer=buf;
    const g=ac.createGain(),f=ac.createBiquadFilter();
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(0.5,t+0.06);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    f.type='lowpass'; f.frequency.setValueAtTime(160,t); f.frequency.exponentialRampToValueAtTime(60,t+dur);
    src.connect(f); f.connect(g); g.connect(this.bus()); src.start(t);
    const o=ac.createOscillator(),og=ac.createGain();
    o.type='sine'; o.frequency.setValueAtTime(38,t); o.frequency.exponentialRampToValueAtTime(24,t+dur);
    og.gain.setValueAtTime(0.0001,t); og.gain.exponentialRampToValueAtTime(0.4,t+0.05); og.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o.connect(og); og.connect(this.bus()); o.start(t); o.stop(t+dur);
    // 中频可闻层
    const o2=ac.createOscillator(),g2=ac.createGain(),f2=ac.createBiquadFilter();
    // 中频层必须落在 120-480Hz：手机扬声器滚降约从 300Hz 开始，
    // 原来的 90→46Hz 基频物理发不出声（用户听不到「轰鸣感」）
    o2.type='sawtooth'; o2.frequency.setValueAtTime(180,t);
    o2.frequency.exponentialRampToValueAtTime(70,t+dur);
    f2.type='lowpass'; f2.frequency.setValueAtTime(900,t); f2.frequency.exponentialRampToValueAtTime(400,t+dur);
    g2.gain.setValueAtTime(0.0001,t); g2.gain.exponentialRampToValueAtTime(0.3,t+0.08);
    g2.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o2.connect(f2); f2.connect(g2); g2.connect(this.bus()); o2.start(t); o2.stop(t+dur);
  },
  /** 射灯电流嗡鸣：增益曲线前 30% 到 92%（与光强 e=1-(1-t)^3 同帧到顶） */
  buzz(){
    if(this.muted()) return; const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime,dur=1.6;
    const o=ac.createOscillator(),g=ac.createGain();
    o.type='sawtooth'; o.frequency.setValueAtTime(110,t);
    const N=24,curve=new Float32Array(N);
    for(let i=0;i<N;i++){ const x=i/(N-1); curve[i]=0.0001+0.12*Math.pow(x,0.35); }
    g.gain.setValueCurveAtTime(curve,t,dur);
    g.gain.exponentialRampToValueAtTime(0.001,t+dur+0.05);
    const f=ac.createBiquadFilter(); f.type='bandpass'; f.frequency.value=700; f.Q.value=1.2;
    o.connect(f); f.connect(g); g.connect(this.bus()); o.start(t); o.stop(t+dur+0.1);
  },
  snap(){ this.noise(0.25,0.5,'highpass',1200); },
  /** 证书到位确认：上行三音（区别于 snap） */
  /* ---------- 恐怖音乐（惩罚走廊专用） ---------- */
  /** 心跳：低频双搏（咚-咚），interval 随距离收紧 */
  _heartbeat(){
    if(this.muted()||!this._horrorOn) return;
    const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime;
    // 两次搏动（0.12s 间隔）
    [0,0.12].forEach(off=>{
      const o=ac.createOscillator(),g=ac.createGain();
      o.type='sine'; o.frequency.value=52;
      g.gain.setValueAtTime(0.0001,t+off);
      g.gain.exponentialRampToValueAtTime(0.32,t+off+0.02);
      g.gain.exponentialRampToValueAtTime(0.001,t+off+0.18);
      o.connect(g); g.connect(this.bus());
      o.start(t+off); o.stop(t+off+0.2);
    });
  },
  /** 耳语：带通噪声扫频（像有人贴着耳朵说话） */
  _whisper(){
    if(this.muted()||!this._horrorOn) return;
    const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime, dur=1.4+Math.random()*1.6;
    const buf=ac.createBuffer(1,ac.sampleRate*dur|0,ac.sampleRate);
    const d=buf.getChannelData(0);
    for(let i=0;i<d.length;i++) d[i]=(Math.random()*2-1)*Math.sin(i/d.length*Math.PI);
    const src=ac.createBufferSource(); src.buffer=buf;
    const f=ac.createBiquadFilter(); f.type='bandpass'; f.Q.value=2.2;
    const base=700+Math.random()*900;
    f.frequency.setValueAtTime(base,t);
    f.frequency.linearRampToValueAtTime(base+400,t+dur*0.5);
    f.frequency.linearRampToValueAtTime(base-200,t+dur);
    const g=ac.createGain(); g.gain.value=0.055;
    src.connect(f); f.connect(g); g.connect(this.bus()); src.start(t);
  },
  /** 金属刮擦：不协和泛音 */
  _scrape(){
    if(this.muted()||!this._horrorOn) return;
    const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime, dur=0.9;
    [311,466,622].forEach(fr=>{
      const o=ac.createOscillator(),g=ac.createGain();
      o.type='sawtooth'; o.frequency.value=fr*(0.9+Math.random()*0.2);
      g.gain.setValueAtTime(0.0001,t);
      g.gain.exponentialRampToValueAtTime(0.02,t+0.3);
      g.gain.exponentialRampToValueAtTime(0.001,t+dur);
      o.connect(g); g.connect(this.bus()); o.start(t); o.stop(t+dur);
    });
  },
  /** 启动恐怖音景：心跳循环 + 随机耳语/刮擦 */
  /** 惩罚走廊的低频压力层（20-40Hz sub-bass 涌动，制造「有什么在接近」的压迫感） */
  startHorrorSub(){
    if(this.muted()) return;
    const ac=this.ac(); if(!ac) return;
    if(this._horrorSub) return;
    const o=ac.createOscillator(),g=ac.createGain();
    o.type='sine'; o.frequency.value=31;
    // LFO 调制增益：4s 周期涌动
    const lfo=ac.createOscillator(),lg=ac.createGain();
    lfo.frequency.value=0.25; lg.gain.value=0.6;
    g.gain.value=0.75;
    lfo.connect(lg); lg.connect(g.gain);
    const f=ac.createBiquadFilter(); f.type='lowpass'; f.frequency.value=80;
    o.connect(f); f.connect(g); g.connect(this.bus());
    o.start(); lfo.start();
    this._horrorSub={o,lfo,g};
  },
  stopHorrorSub(){
    if(!this._horrorSub) return;
    try{ this._horrorSub.o.stop(); this._horrorSub.lfo.stop(); }catch(e){}
    this._horrorSub=null;
  },
  startHorror(){
    if(this._horrorOn) return;
    this._horrorOn=true;
    this._hbInterval=1100;             // 心跳间隔（走廊推进会收紧）
    const beat=()=>{
      if(!this._horrorOn) return;
      this._heartbeat();
      this._hbTimer=setTimeout(beat,this._hbInterval);
    };
    beat();
    const atmos=()=>{
      if(!this._horrorOn) return;
      if(Math.random()<0.6) this._whisper(); else this._scrape();
      this._atmosTimer=setTimeout(atmos,2600+Math.random()*2600);
    };
    this._atmosTimer=setTimeout(atmos,1600);
  },
  /** 走廊推进时收紧心跳 */
  setHorrorTension(x){
    this._hbInterval=1100-650*Math.min(Math.max(x,0),1);
  },
  stopHorror(){
    this._horrorOn=false;
    clearTimeout(this._hbTimer); clearTimeout(this._atmosTimer);
  },

  /** 惩罚音：低沉下行 + 高频耳鸣（惩罚结果的听觉标识） */
  punish(){
    if(this.muted()) return;
    const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime, dur=1.8;
    // 下行低音（像判罚落槌）
    const o=ac.createOscillator(),g=ac.createGain();
    o.type='sawtooth';
    o.frequency.setValueAtTime(220,t);
    o.frequency.exponentialRampToValueAtTime(48,t+0.9);
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(0.34,t+0.05);
    g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    const f=ac.createBiquadFilter(); f.type='lowpass';
    f.frequency.setValueAtTime(1200,t); f.frequency.exponentialRampToValueAtTime(180,t+dur);
    o.connect(f); f.connect(g); g.connect(this.bus());
    o.start(t); o.stop(t+dur);
    // 高频耳鸣（刺耳，持续）
    const o2=ac.createOscillator(),g2=ac.createGain(),f2=ac.createBiquadFilter();
    o2.type='square'; o2.frequency.value=3150;
    f2.type='bandpass'; f2.frequency.value=3150; f2.Q.value=6;
    g2.gain.setValueAtTime(0.0001,t);
    g2.gain.exponentialRampToValueAtTime(0.055,t+0.35);
    g2.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o2.connect(f2); f2.connect(g2); g2.connect(this.bus());
    o2.start(t); o2.stop(t+dur);
  },
  arrive(){
    if(this.muted()) return; const ac=this.ac(); if(!ac) return;
    const t=ac.currentTime;
    [523.25,659.25,783.99].forEach((f,i)=>{
      const o=ac.createOscillator(),g=ac.createGain();
      o.type='triangle'; o.frequency.value=f;
      g.gain.setValueAtTime(0.0001,t+i*0.09);
      g.gain.exponentialRampToValueAtTime(0.16,t+i*0.09+0.02);
      g.gain.exponentialRampToValueAtTime(0.0001,t+i*0.09+0.9);
      o.connect(g); g.connect(this.bus()); o.start(t+i*0.09); o.stop(t+i*0.09+0.95);
    });
  },
  step(vol){ this.noise(0.09,vol,'bandpass',320,1.1); },

  /* ---- 环境乐：速度联动节奏/音量，绝对时间校准 ---- */
  startAmbient(){ if(this._ambTimer) return; this._ambStep=0; this._ambSpeed=0.3; this._ambNext=performance.now(); this._ambTick(); },
  /** 环境乐总增益（duck）：视频有原声时压低铺乐，避免盖住人声/音效 */
  /** 切换环境乐音阶（惩罚用小调） */
  setAmbientDark(on){
    if(!!this._ambDark===!!on) return;
    this._ambDark=!!on;
    if(this._ambTimer){ clearTimeout(this._ambTimer); this._ambTimer=null; this._ambNext=performance.now(); this._ambTick(); }
  },
  setAmbientGain(g){
    // 下限 0.02：gain=0 会让 exponentialRampToValueAtTime 抛 RangeError，
    // 异常发生在定时器回调里 → ambient 永久静默停止
    const v=Math.min(Math.max(g,0.02),1);
    if(Math.abs(v-this._ambGain)<0.01) return;
    this._ambGain=v;
  },
  setAmbientSpeed(sp){
    const v=Math.min(Math.max(sp,0.05),1);
    if(Math.abs(v-this._ambSpeed)<0.04) return;
    this._ambSpeed=v;
    if(this._ambTimer){
      clearTimeout(this._ambTimer); this._ambTimer=null;
      // 重排前必须重置时间基准：_ambNext 是累加的，
      // 每次重排都让它继续累加 → 逐渐超前真实时间，
      // 失步检测只查「落后」查不到「超前」→ 环境乐长时间静默
      this._ambNext=performance.now();
      this._ambTick();
    }
  },
  stopAmbient(){ if(this._ambTimer){ clearTimeout(this._ambTimer); this._ambTimer=null; } },
  stopAll(){ this.stopAmbient(); },
  _ambTick(){
    if(this._ambTimer) clearTimeout(this._ambTimer);
    const sp=this._ambSpeed;
    if(this.muted()||!this.ac()){
      this._ambTimer=setTimeout(()=>this._ambTick(),400);
      return;
    }
    // 惩罚档：改用小调音阶（阴森），普通档是五声音阶（喜庆）
    const notes=this._ambDark
      ?[261.63,311.13,349.23,415.30,466.16]     // C 小调
      :[261.63,293.66,329.63,392.00,440.00];    // 五声音阶
    const step=this._ambStep;
    const f=notes[step%notes.length];
    // duck 平滑：音量用 setTargetAtTime 跟踪当前 _ambGain，
    // 避免正在播的长音以旧音量播完、下一条瞬间跳变（与视频原声交接时打架）
    const vol=0.10+0.20*sp;
    this.tone(f,null,0.55,vol,'triangle',0,this._ambGain);
    if(step%2===0) this.tone(f/2,null,0.95,vol*0.5,'sine',0,this._ambGain);
    this._ambStep++;
    this._ambNext+=1300-920*sp;
    // 失步检测：后台标签 setTimeout 被节流，_ambNext 会落后真实时间。
    // 若落后超过一个音符间隔就直接重新对齐（否则回前台会 0ms 连发 = 机关枪）
    const now=performance.now();
    const interval=1300-920*sp;
    // 双向失步检测：落后（后台节流）或超前（累加漂移）都要重新对齐
    if(this._ambNext<now-300 || this._ambNext>now+interval*1.5) this._ambNext=now;
    this._ambTimer=setTimeout(()=>this._ambTick(),Math.max(60,this._ambNext-now));
  }
};
export {SFX};
