/* ============================================================
   state/machine.js — 状态机层（唯一职责：阶段流转与守卫）
   状态：rain → focus → video → walk → letter → (restart→rain)
   所有转移通过 transition(to) 统一入口，附带进入动作
   ============================================================ */
import { SFX } from '../core/sfx.js?v=100';
import { Prize } from '../core/prize.js?v=100';
import { Config } from '../core/config.js?v=100';

const $=id=>document.getElementById(id);

/* 状态表：进入动作集中管理 */
const STATES={
  rain:{
    enter(m){
      $('rainHint').textContent='点红包';
      $('rainGL').style.display='';
      $('letterHint').textContent='';
      $('rainVideoStage').style.display='none';
      $('rainLetterStage').style.display='none';
      m.rain.start();
    }
  },
  focus:{
    enter(m,payload){
      $('rainHint').textContent='再点一下拆开';
      m._tearTimer=setTimeout(()=>{
        if(m.phase==='focus') m.machine.transition('video');
      },3500);
    }
  },
  tearing:{
    enter(m){
      $('rainHint').textContent='';
    }
  },
  video:{
    enter(m){
      $('rainHint').textContent='';
      $('rainVideoStage').style.display='block';
      const v=$('rainVideo');
      v.currentTime=0; v.volume=1; v.style.opacity='0';
      v.style.transition='opacity .35s';
      // 舞台层始终不透明（可见性不依赖 CSS 过渡 —— 后台标签过渡会被暂停）
      $('rainVideoStage').style.opacity='1';
      $('rainVideoStage').style.zIndex='54';
      void v.offsetWidth;                       // 强制 reflow，让 video 元素淡入生效
      // 视频原声正常播放；ambient 压低到 12% 只做铺底，不再盖住原声
      SFX.startAmbient();
      SFX.setAmbientSpeed(0.4);
      SFX.setAmbientGain(0.12);
      v.onended=()=>m.machine.transition('walk');
      // 已在 tear 的用户手势内解锁；此处若仍失败则退回静音播放（总有画面）
      v.play().then(()=>{
        v.style.opacity='1';
      }).catch(()=>{
        try{ v.muted=true; v.play().then(()=>{ v.style.opacity='1'; }).catch(()=>{
          m.machine.transition('walk');
        }); }catch(e){ m.machine.transition('walk'); }
      });
      // 到台前 0.5s 音量渐出
      v.addEventListener('timeupdate',()=>{
        const remain=v.duration-v.currentTime;
        if(remain<0.5&&remain>0){ try{ v.volume=Math.max(0,remain/0.5); }catch(e){} }
      });
    }
  },
  walk:{
    enter(m){
      // 交接顺序（避免闪现/黑帧）：
      //   1) 视频层立刻接管（其自身已淡入，铺满黑底）
      //   2) 走廊层淡入 0.35s（黑底上有渐显的走廊，不是硬切）
      //   3) 走廊不透明后再撤视频层；红包 3D 层直到走廊完全就位才隐藏
      // 交接结构（不依赖 CSS 过渡是否运行）：
      //   走廊层立即不透明显示（永远可见）
      //   视频层 z-index 抬到走廊之上并淡出 → 淡出的过程自然露出走廊
      //   视频层完全撤下后，红包 3D 层才隐藏
      $('rainLetterStage').style.opacity='1';
      $('rainLetterStage').style.zIndex='53';
      $('rainLetterStage').style.display='block';
      $('rainVideoStage').style.zIndex='54';
      $('rainVideoStage').style.transition='opacity .35s';
      $('rainVideoStage').style.opacity='1';
      m.letter.setPrize(m.prize.name,m.prize.emoji,m.prize.tier);
      m.letter.show();
      SFX.roar();                            // 启动轰鸣
      SFX.setAmbientGain(0.6);               // 走廊段铺乐恢复
      m.letter.onSpeed=sp=>SFX.setAmbientSpeed(sp/2.2);
      m.letter.onSpotStart=()=>SFX.buzz();
      m.letter.onSpotFull=()=>SFX.snap();
      // 强制 reflow 后再淡出视频层，让过渡真正开始
      void $('rainVideoStage').offsetWidth;
      $('rainVideoStage').style.opacity='0';
      setTimeout(()=>{
        $('rainVideoStage').style.display='none';
        $('rainVideoStage').style.opacity='1';
        $('rainVideoStage').style.zIndex='52';
        $('rainGL').style.display='none';    // 走廊就位后才隐藏红包层
        m.rain.stop();
        setTimeout(()=>{
          m.letter.startWalk();
          m._waitWalkDone();
        },400);
      },350);
    }
  },
  letter:{
    enter(m){
      SFX.snap();
      $('letterHint').textContent='恭喜！点击任意处再来一次';
    }
  }
};

class Machine{
  constructor(host){ this.host=host; this.phase='rain'; }
  transition(to,payload){
    if(this.phase===to) return;
    const st=STATES[to];
    this.phase=to;
    this.host.phase=to;              // 单一真相源：host.phase 永远跟随状态机
    if(st&&st.enter) st.enter(this.host,payload);
    if(this.host.onPhase) this.host.onPhase(to);
  }
}
export {Machine,STATES,$};
