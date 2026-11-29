/* 红包雨主逻辑（全 3D）：
   3D 红包雨 → 点击 dolly-in 聚焦 → 黑场撕开过渡 → 绿幕视频 → 3D 走廊 → 邀请函 */
import { RainScene3D } from './rain3d.js';
import { CorridorScene } from './corridor.js?v=76';

const $=id=>document.getElementById(id);
let PRIZES=[
  {name:'谢谢参与',emoji:'😐',w:50},
  {name:'5 元红包',emoji:'💰',w:25},
  {name:'10 元红包',emoji:'💎',w:15},
  {name:'免单一次',emoji:'🎫',w:10}
];
(function loadConfig(){
  try{
    const xhr=new XMLHttpRequest();
    xhr.open('GET','config.json',true);
    xhr.onload=()=>{
      try{
        window.__cfgStatus='ok';
        const d=JSON.parse(xhr.responseText);
        if(Array.isArray(d.奖品)&&d.奖品.length){
          PRIZES=d.奖品.map(p=>({name:p.name,emoji:p.emoji||'🎁',w:Math.max(0.01,Number(p.weight)||1),isPenalty:!!p.isPenalty}));
          if(window.App) App._prizes=PRIZES;
        }
      }catch(e){ window.__cfgStatus='parse:'+e.message.slice(0,50); }
    };
    xhr.onerror=()=>{ window.__cfgStatus='network-err'; };
    xhr.send();
  }catch(e){ window.__cfgStatus='ERR:'+e.message.slice(0,60); }
})();
const drawPrize=function(){
  // banPenalty=true = 禁用惩罚项；经过临时切换（switchCount>0）= 后门必出非惩罚
  const banned=!!(this&&this.banPenalty);
  const switched=!!(this&&this.switchCount>0);
  let pool=PRIZES.filter(p=>!(p.isPenalty&&(banned||switched)));
  const src=pool.length?pool:PRIZES.filter(p=>!p.isPenalty);
  if(!src.length) return PRIZES[0];
  let r=Math.random()*src.reduce((s,p)=>s+p.w,0);
  for(const p of src){ r-=p.w; if(r<=0){
    // 奖品等级：非惩罚且权重≤15 视为"大额奖"（灯光用品红/酒红）
    p.tier=(!p.isPenalty&&p.w<=15)?'premium':'normal';
    return p;
  } }
  return src[0];
};

/* ---------- 音效 ---------- */
const SFX={
  _ac:null,
  ac(){ if(!this._ac){const A=window.AudioContext||window.webkitAudioContext; if(A) this._ac=new A();}
        if(this._ac&&this._ac.state==='suspended') this._ac.resume(); return this._ac; },
  muted(){ const s=$('soundToggle'); return s&&!s.checked; },
  tone(f0,f1,dur,vol,type='sine'){
    if(this.muted())return; const ac=this.ac(); if(!ac)return;
    const t=ac.currentTime,o=ac.createOscillator(),g=ac.createGain();
    o.type=type;o.frequency.setValueAtTime(f0,t);
    if(f1)o.frequency.exponentialRampToValueAtTime(f1,t+dur);
    g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+dur+0.02);
  },
  pop(){this.tone(320,80,0.14,0.22);},
  click(){this.tone(500,null,0.05,0.15,'square');},
  roar(){
    if(this.muted())return;const ac=this.ac();if(!ac)return;
    const t=ac.currentTime,dur=1.6;
    const buf=ac.createBuffer(1,ac.sampleRate*dur|0,ac.sampleRate);
    const d=buf.getChannelData(0);let last=0;
    for(let i=0;i<d.length;i++){const n=Math.random()*2-1;last=last*0.985+n*0.015;d[i]=last*3.2;}
    const src=ac.createBufferSource();src.buffer=buf;
    const g=ac.createGain(),f=ac.createBiquadFilter();
    g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.7,t+0.06);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    f.type='lowpass';f.frequency.setValueAtTime(160,t);f.frequency.exponentialRampToValueAtTime(60,t+dur);
    src.connect(f);f.connect(g);g.connect(ac.destination);src.start(t);
    const o=ac.createOscillator(),og=ac.createGain();
    o.type='sine';o.frequency.setValueAtTime(38,t);o.frequency.exponentialRampToValueAtTime(24,t+dur);
    og.gain.setValueAtTime(0.0001,t);og.gain.exponentialRampToValueAtTime(0.5,t+0.05);og.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o.connect(og);og.connect(ac.destination);o.start(t);o.stop(t+dur);
  },
  buzz(){
    if(this.muted())return;const ac=this.ac();if(!ac)return;
    const t=ac.currentTime,dur=1.6;
    const o=ac.createOscillator(),g=ac.createGain();
    o.type='sawtooth';
    o.frequency.setValueAtTime(50,t);
    g.gain.setValueAtTime(0.001,t);
    g.gain.exponentialRampToValueAtTime(0.12,t+dur);   // 渐强=光渐亮
    g.gain.exponentialRampToValueAtTime(0.001,t+dur+0.05);
    const f=ac.createBiquadFilter();f.type='bandpass';f.frequency.value=180;f.Q.value=2;
    o.connect(f);f.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+dur+0.1);
  },
  _ambTimer:null,_ambStep:0,_ambSpeed:1,
  startAmbient(){
    if(this._ambTimer) return;
    this._ambStep=0;this._ambSpeed=0.3;   // 起步慢节奏
    this._ambTick();
  },
  _ambTick(){
    // 节奏与音量随速度：speed∈[0,1] → interval 1300ms→380ms，音量 0.05→0.13
    if(this._ambTimer) clearTimeout(this._ambTimer);
    const sp=this._ambSpeed;
    if(window.App&&App.banPenalty===undefined) {/*noop*/}
    if(this.muted()){ this._ambTimer=setTimeout(()=>this._ambTick(),400); return; }
    const ac=this.ac(); if(!ac){ this._ambTimer=setTimeout(()=>this._ambTick(),400); return; }
    const notes=[261.63,293.66,329.63,392.00,440.00];
    const step=this._ambStep;
    const f=notes[step%notes.length];
    const vol=0.04+0.09*sp;               // 音量随速度
    this.tone(f,null,0.55,vol,'triangle');
    if(step%2===0) this.tone(f/2,null,0.95,vol*0.5,'sine');
    this._ambStep++;
    // 下一个音符的间隔：速度快→节奏密
    const interval=1300-920*sp;
    this._ambTimer=setTimeout(()=>this._ambTick(),interval);
  },
  /** 由走廊每帧调用：传入归一化速度 0..1 */
  setAmbientSpeed(sp){
    this._ambSpeed=Math.min(Math.max(sp,0.05),1);
  },
  stopAmbient(){
    if(this._ambTimer){ clearTimeout(this._ambTimer); this._ambTimer=null; }
  },
  snap(){
    if(this.muted())return;const ac=this.ac();if(!ac)return;
    const t=ac.currentTime;
    const buf=ac.createBuffer(1,ac.sampleRate*0.25|0,ac.sampleRate);
    const d=buf.getChannelData(0);
    for(let i=0;i<d.length;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3);
    const src=ac.createBufferSource();src.buffer=buf;
    const g=ac.createGain();g.gain.value=0.5;
    const f=ac.createBiquadFilter();f.type='highpass';f.frequency.value=1200;
    src.connect(f);f.connect(g);g.connect(ac.destination);src.start(t);
  }
};

/* ---------- 主流程 ---------- */
const App={
  phase:'rain',prize:null,switchCount:0,banPenalty:false,
  init(){
    this.rain=new RainScene3D($('rainGL'));
    this.letter=new CorridorScene($('letterGL'));
    this.rain.start();
    $('rainHint').textContent='点红包';
    this.bind();
  },
  bind(){
    // 3D 红包拾取（点击）：rain 态选中红包；focus 态点击任意处撕开
    $('rainGL').addEventListener('click',e=>{
      if(this.phase==='focus'){ clearTimeout(this._tearTimer); this.tearTransition(); return; }
      if(this.phase!=='rain') return;
      const result=this.rain.pick(e.clientX,e.clientY);
      if(result){
        this.phase='focus';
        SFX.pop();
        if(result==='switch') SFX.whoosh();       // 切换红包的破空声
        $('rainHint').textContent='再点一下拆开';
        // dolly-in 后等待用户再点一次拆开；3.5s 超时自动推进（防呆）
        clearTimeout(this._tearTimer);
        this._tearTimer=setTimeout(()=>{ if(this.phase==='focus') this.tearTransition(); },3500);
      }
    });
    // 视频点击恢复播放（ended 回调统一在 tearTransition 的 onended 注册）
    const v=$('rainVideo');
    v.addEventListener('click',()=>{ if(v.paused&&this.phase==='video') v.play().catch(()=>{}); });
    // 视频加载失败兜底：3.5s 未起播直接跳走廊
    v.addEventListener('error',()=>{ if(this.phase==='video') this.showLetter(); });
    v.addEventListener('stalled',()=>{ setTimeout(()=>{ if(this.phase==='video'&&v.paused) this.showLetter(); },3000); });
    // 点击证书舞台 → 重新开始（证书到位即终态，免拆除）
    $('rainLetterStage').addEventListener('click',()=>{
      if(this.phase==='letter') this.restart();
    });
    // 设置悬浮窗
    const pop=$('settingsPop'),mask=$('popMask');
    $('settingsBtn').addEventListener('click',()=>{
      const open=pop.classList.toggle('show');
      pop.setAttribute('aria-hidden',String(!open));
      mask.hidden=!open;
      requestAnimationFrame(()=>mask.classList.toggle('show',open));
      SFX.click();
    });
    mask.addEventListener('click',()=>{
      pop.classList.remove('show');mask.classList.remove('show');
      setTimeout(()=>mask.hidden=true,180);
    });
    $('soundToggle').addEventListener('change',()=>SFX.click());
    this.banPenalty=false;
    addEventListener('resize',()=>{
      this.rain.onResize();
      this.letter.onResize();
    });
    document.addEventListener('pointerdown',()=>SFX.ac(),{once:true});
    document.addEventListener('contextmenu',e=>e.preventDefault());
    // 切后台回来：按 phase 快进到稳定态，防定时器与动画脱钩
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden) return;
      if(this.phase==='video'){
        const v=$('rainVideo');
        if(v.paused){ this.showLetter(); }
      }
    });
  },
  /* 黑场撕开过渡：3D 聚焦完成 → 暗场 → 视频亮起（亮度衔接） */
  tearTransition(){
    this.phase='tearing';
    App.switchCount=this.rain.switchCount||0;
    this.prize=drawPrize.call(App);          // 拆开瞬间定奖；切换过后门生效
    $('rainHint').textContent='';
    SFX.pop();
    // 撕开音后视频亮起：黑场 0.35s 让暗部自然衔接
    setTimeout(()=>{
      this.phase='video';
      $('rainDim').classList.add('show');   // 黑场过渡
      $('rainVideoStage').style.display='block';
      const v=$('rainVideo');
      v.currentTime=0;v.muted=true;v.style.opacity='0';
      v.style.transition='opacity .35s';
      v.onended=()=>this.showLetter();
      v.play().then(()=>{v.muted=true;v.style.opacity='1';setTimeout(()=>$('rainDim').classList.remove('show'),200);}).catch(()=>{});
      // 视频只留音乐：全程静音+ambient 铺底
      SFX.startAmbient();
      SFX.setAmbientSpeed(0.4);
      // 到台前 0.5s：音量渐出只留音乐（兼容未来带音轨视频）
      v.addEventListener('timeupdate',()=>{
        const remain=v.duration-v.currentTime;
        if(remain<0.5&&remain>0){ try{ v.volume=Math.max(0,remain/0.5); }catch(e){} }
      });
    },350);
  },
  showLetter(){
    this.phase='walk';
    this.rain.stop();          // 停掉红包雨渲染（省 GPU）
    $('rainGL').style.display='none';
    $('rainVideoStage').style.display='none';
    $('rainLetterStage').style.display='block';
    $('rainHint').textContent='';
    this.letter.setPrize(this.prize.name,this.prize.emoji);
    this.letter.show();
    this.letter.onTearDone=null;
    setTimeout(()=>{
      this.letter.startWalk();
      $('letterHint').textContent='';
      SFX.startAmbient();                      // 走廊推进全程配乐（五声音阶）
      SFX.roar();                              // 启动轰鸣叠加
      // 射灯音效钩子：起音嗡鸣 + 全亮 snap（声画同帧）
      this.letter.onSpotStart=()=>SFX.buzz();
      this.letter.onSpotFull=()=>SFX.snap();
      // 每帧速度 → 音乐节奏
      this.letter.onSpeed=sp=>{
        const vmax=2.4;   // 速度表峰值（手动标定）
        SFX.setAmbientSpeed(sp/vmax);
      };
      this._waitWalk();
    },400);
  },
  _waitWalk(){
    // 回调驱动（corridor walkDone 时触发 onWalkDone），另挂 6s 兜底防后台冻结死锁
    this.letter.onWalkDone=()=>{
      this.phase='letter';
      SFX.snap();
      // ambient 已在走廊启动时开始，这里保持播放
      $('letterHint').textContent='再来一次';
    };
    setTimeout(()=>{
      if(this.phase==='walk'&&!this.letter.walkDone){
        // 后台冻结兜底：直接快进到到位状态
        const L=this.letter;
        L.walkT=1;L.walkDone=true;
        L.camera.position.copy(L.camEnd);
        L.camera.lookAt(0,1.08,-L.LEN+2.8);
        L.spotT=1;L.spotDone=true;
        L.spot.intensity=130;
        L.spot.position.set(0,3.3,-L.LEN+2.8);
        L.spotTarget.position.set(0,1.06,-L.LEN+2.8);
        if(L.onWalkDone){ const cb=L.onWalkDone; L.onWalkDone=null; cb(); }
      }
    },6000);
  },
  restart(){
    this.phase='rain';
    SFX.stopAmbient();
    $('letterHint').textContent='';
    $('rainGL').style.display='';
    $('rainHint').textContent='点红包';
    this.letter.hide();
    $('rainLetterStage').style.display='none';
    $('letterHint').textContent='';
    $('rainHint').textContent='点红包';
    // 重置红包雨
    this.rain.focusing=false;this.rain.picked=null;this.rain.focusT=0;
    this.rain.camera.position.z=7;
    this.rain.camera.lookAt(0,0,0);
    this.rain._buildRain();
    this.rain.start();
  }
};

App.init();
App._prizes=PRIZES;
window.App=App;
