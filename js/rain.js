/* ============================================================
   rain.js — 应用入口（唯一职责：装配各层 + 事件绑定 + 主循环）
   分层：core/config(配置) core/prize(定奖) core/sfx(音效)
        state/machine(状态机) state/actions(动作)
        scenes/rain3d(红包雨) scenes/corridor(走廊)
   ============================================================ */
import { RainScene3D } from './scenes/rain3d.js?v=100';
import { CorridorScene } from './scenes/corridor.js?v=100';
import { SFX } from './core/sfx.js?v=100';
import { Config } from './core/config.js?v=100';
import { Machine,$ } from './state/machine.js?v=100';
import { Actions } from './state/actions.js?v=100';

const App={
  phase:'rain',prize:null,switchCount:0,banPenalty:false,
  rain:null,letter:null,machine:null,

  init(){
    Config.load();                          // 异步加载，tear 时 await
    this.rain=new RainScene3D($('rainGL'));
    this.letter=new CorridorScene($('letterGL'));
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
    $('soundToggle').addEventListener('change',()=>{
      SFX.click();
      SFX.setMuted(!$('soundToggle').checked);
      if(SFX.muted()){
        SFX.stopAmbient();
      }else if(this.phase==='video'||this.phase==='walk'){
        // 重新打开声音必须恢复 ambient，否则铺乐永远消失（氛围断裂）
        SFX.startAmbient();
        SFX.setAmbientSpeed(this.phase==='video'?0.4:0.6);
        SFX.setAmbientGain(this.phase==='video'?0.12:0.6);
      }
    });
    addEventListener('resize',()=>{ this.rain.onResize(); this.letter.onResize(); });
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
      // 恢复 ambient（按当前阶段的 duck 值）
      if(this.phase==='video'||this.phase==='walk'){
        SFX.startAmbient();
        SFX.setAmbientSpeed(this.phase==='video'?0.4:0.6);
        SFX.setAmbientGain(this.phase==='video'?0.12:0.6);
      }
    });
  },

  /** walk 完成回调（corridor 调用） */
  _waitWalkDone(){ Actions.waitWalkDone(this); },

  /** 撕开（动作层入口，供状态机超时调用） */
  tear(){ return Actions.tear(this); },

  /** 证书阶段点击重开 */
  restart(){ Actions.restart(this); }
};

if(document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',()=>App.init());
}else{
  App.init();
}
window.App=App;
