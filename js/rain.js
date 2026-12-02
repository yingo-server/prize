/* ============================================================
   rain.js — 应用入口（唯一职责：装配各层 + 事件绑定 + 主循环）
   分层：core/config(配置) core/prize(定奖) core/sfx(音效)
        state/machine(状态机) state/actions(动作)
        scenes/rain3d(红包雨) scenes/corridor(走廊)
   ============================================================ */
import { RainScene3D } from './scenes/rain3d.js?v=110';
import { CorridorScene } from './scenes/corridor.js?v=110';
import { SFX } from './core/sfx.js?v=101';
import { Config } from './core/config.js?v=101';
import { Machine } from './state/machine.js?v=110';
import { $ } from './state/dom.js?v=101';
import { Actions } from './state/actions.js?v=110';

const App={
  phase:'rain',prize:null,switchCount:0,banPenalty:false,skipVideo:false,
  // 档位勾选（奖池过滤）：[含惩罚,含小奖,含中奖,含大奖]，默认全开
  grades:[true,true,true,true],
  rain:null,letter:null,machine:null,

  init(){
    Config.load();                          // 异步加载，tear 时 await
    // 恢复上次设置（localStorage 在 minis:// 下可用；不可用则静默忽略）
    try{
      const s=JSON.parse(localStorage.getItem('rainSettings')||'{}');
      this.banPenalty=!!s.banPenalty;
      this.forcePenalty=!!s.forcePenalty;
      this.skipVideo=!!s.skipVideo;
      // 旧版本只存 banPenalty → 映射为「惩罚档关闭」；新版本存 grades 数组
      if(Array.isArray(s.grades)&&s.grades.length===4){
        this.grades=s.grades.map(x=>!!x);
      }else{
        this.grades=[!this.banPenalty,true,true,true];
      }
      // 旧 banPenalty 开关已由档位勾选替代：关闭惩罚档时同步勾选态
      this.banPenalty=!this.grades[0];
      if(s.muted!==undefined){
        $('soundToggle').checked=!s.muted;
        SFX.setMuted(!!s.muted);
      }
      for(let i=0;i<4;i++){
        const el=$('grade'+i+'Toggle');
        if(el) el.checked=!!this.grades[i];
      }
      $('forcePenaltyToggle').checked=this.forcePenalty;
      $('skipVideoToggle').checked=this.skipVideo;
    }catch(e){}
    this.rain=new RainScene3D($('rainGL'));
    // 走廊延迟到 walk 阶段创建：首屏只持有一个 WebGL 上下文，
    // 不再为不可见场景预生成四档贴图与整张 120 米走廊。
    this.letter=null;
    this.machine=new Machine(this);
    this.rain.start();
    this.bind();
  },

  bind(){
    // 红包点击（rain/focus 两态复用）
    $('rainGL').addEventListener('click',e=>Actions.pickEnvelope(this,e.clientX,e.clientY));
    // 视频点击恢复
    const v=$('rainVideo');
    v.addEventListener('click',()=>{ if(v.paused&&this.phase==='video') v.play().catch(()=>{}); });
    // 证书舞台：walk 提示 / letter 重开
    $('rainLetterStage').addEventListener('click',()=>Actions.tapLetter(this));
    // 设置悬浮窗
    const pop=$('settingsPop'),mask=$('popMask'),setBtn=$('settingsBtn');
    const closePop=()=>{
      pop.classList.remove('show');mask.classList.remove('show');
      pop.setAttribute('aria-hidden','true');
      setTimeout(()=>mask.hidden=true,180);
      // 焦点归还给触发按钮
      try{ setBtn.focus(); }catch(e){}
    };
    setBtn.addEventListener('click',()=>{
      const open=pop.classList.toggle('show');
      pop.setAttribute('aria-hidden',String(!open));
      mask.hidden=!open;
      requestAnimationFrame(()=>mask.classList.toggle('show',open));
      SFX.click();
      // 焦点移入弹窗（键盘用户能直接操作开关）
      if(open) setTimeout(()=>{ try{ $('soundToggle').focus(); }catch(e){} },60);
    });
    mask.addEventListener('click',closePop);
    // Esc 关闭弹窗
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&pop.classList.contains('show')) closePop();
    });
    $('soundToggle').addEventListener('change',()=>{
      SFX.click();
      SFX.setMuted(!$('soundToggle').checked);
      if(SFX.muted()) SFX.stopAmbient();
      else this.syncAmbient();
      this.saveSettings();
    });
    // 档位勾选：勾选 = 该档进入奖池（替代旧的「禁用惩罚奖」单开关）。
    // 「惩罚」档勾掉等价于旧 banPenalty；banPenalty 字段仍同步维护，
    // 供 auto 撕开等旧语义路径引用
    for(let i=0;i<4;i++){
      $('grade'+i+'Toggle').addEventListener('change',()=>{
        SFX.click();
        this.grades[i]=$('grade'+i+'Toggle').checked;
        this.banPenalty=!this.grades[0];   // 惩罚档勾选态镜像到旧字段
        this.saveSettings();
      });
    }
    // 跳过视频动画：撕开后直接进走廊（仍会定奖）
    $('skipVideoToggle').addEventListener('change',()=>{
      SFX.click();
      this.skipVideo=$('skipVideoToggle').checked;
      this.saveSettings();
    });
    // 必中惩罚（调试）：定奖时强制抽惩罚项
    $('forcePenaltyToggle').addEventListener('change',()=>{
      SFX.click();
      this.forcePenalty=$('forcePenaltyToggle').checked;
      this.saveSettings();
    });
    // resize 合并到一帧执行（连续 resize 事件会重建多次）
    let resizeRaf=0;
    this._onResize=()=>{
      cancelAnimationFrame(resizeRaf);
      resizeRaf=requestAnimationFrame(()=>{
        if(this.rain) this.rain.onResize();
        if(this.letter) this.letter.onResize();
      });
    };
    addEventListener('resize',this._onResize,{passive:true});
    // 转屏打断聚焦态：回到 rain，保留 switchCount（不吞后门）
    this.rain.onFocusInterrupted=(switches)=>{
      clearTimeout(this._tearTimer);
      clearInterval(this._countTimer);
      // 回填切换计数：转屏重建会丢弃场景状态，但用户的切换承诺要保留
      if(switches) this.rain.switchCount=switches;
      if(this.phase==='focus') this.machine.transition('rain');
    };
    // 首次用户手势：恢复 AudioContext + 预解锁视频播放权限
    // （video.play() 需要用户激活；提前解锁可避免后续 await 跨任务导致许可失效）
    document.addEventListener('pointerdown',()=>{
      SFX.ac();
      Actions.unlockVideo();
    },{capture:true});
    document.addEventListener('touchstart',()=>{
      SFX.ac();
      Actions.unlockVideo();
    },{capture:true});
    document.addEventListener('contextmenu',e=>e.preventDefault());

    // 键盘可达性：Enter/Space 选中一个随机红包（canvas 对键盘不可操作）
    document.addEventListener('keydown',e=>{
      if(e.key!=='Enter'&&e.key!==' ') return;
      if(this.phase!=='rain'&&this.phase!=='focus') return;
      const tag=(document.activeElement&&document.activeElement.tagName)||'';
      if(tag==='INPUT'||tag==='BUTTON'||tag==='TEXTAREA') return;
      e.preventDefault();
      const items=this.rain.items.filter(m=>!m.userData.released);
      if(!items.length) return;
      const m=items[Math.floor(Math.random()*items.length)];
      // 投影到屏幕坐标复用 pick 逻辑
      const v=m.position.clone().project(this.rain.camera);
      const x=(v.x*0.5+0.5)*innerWidth, y=(-v.y*0.5+0.5)*innerHeight;
      Actions.pickEnvelope(this,x,y);
    });
    // 切后台：video 阶段直接跳走廊
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){
        // 切后台：停掉 ambient（后台 setTimeout 被节流，回前台会失步爆发）
        SFX.stopAmbient();
        return;
      }
      // 回前台
      if(this.phase==='video'){
        const v=$('rainVideo');
        if(v.paused) this.machine.transition('walk');
      }
      this.syncAmbient();
    });
  },

  /** 首次进入走廊时才创建渲染器和场景。 */
  ensureLetter(){
    if(!this.letter) this.letter=new CorridorScene($('letterGL'));
    return this.letter;
  },

  /** walk 完成回调（corridor 调用） */
  _waitWalkDone(){ Actions.waitWalkDone(this); },

  /** 撕开（动作层入口，供状态机超时调用）
      opts.auto=true 表示「用户没主动确认就被自动撕开」→ 排除惩罚项 */
  tear(opts){ return Actions.tear(this,opts||{}); },

  /** 持久化设置到 localStorage（minis:// 下不可用时静默忽略） */
  saveSettings(){
    try{
      localStorage.setItem('rainSettings',JSON.stringify({
        muted:SFX.muted(),
        grades:this.grades,
        skipVideo:this.skipVideo,
        forcePenalty:this.forcePenalty
      }));
    }catch(e){}
  },

  /** 统一 ambient 策略（单点真相）
      规则：video 阶段原声独占 → 不起 ambient（铺乐会盖住本就很轻的原声）；
            walk 阶段恢复铺乐；其余阶段无铺乐。
      静音开关与切后台回前台都走这里，避免各处策略不一致。 */
  syncAmbient(){
    if(SFX.muted()){ SFX.stopAmbient(); return; }
    if(this.phase==='walk'){
      SFX.startAmbient();
      SFX.setAmbientSpeed(0.6);
      SFX.setAmbientGain(0.6);
    }else if(this.phase==='video'){
      SFX.stopAmbient();
    }else{
      SFX.stopAmbient();
    }
  },

  /** 统一倒计时管理（动作层入口，供状态机调用）
      注意签名：Actions.armTearTimer(ms, host) —— ms 在前，避免与 host 混淆 */
  armTearTimer(ms){ return Actions.armTearTimer(ms,this); },

  /** 证书阶段点击重开 */
  restart(){ Actions.restart(this); }
};

if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',()=>App.init());
}else{
  App.init();
}
window.App=App;
// 调试出口：便于在 DevTools/自动化里检查音频与场景状态
window.SFX=SFX;
