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
  video:{
    enter(m){
      $('rainHint').textContent='';
      $('rainDim').classList.add('show');
      $('rainVideoStage').style.display='block';
      const v=$('rainVideo');
      v.currentTime=0; v.muted=true; v.style.opacity='0';
      v.style.transition='opacity .35s';
      v.onended=()=>m.machine.transition('walk');
      v.play().then(()=>{
        v.muted=true;                       // 视频只留音乐
        v.style.opacity='1';
        setTimeout(()=>$('rainDim').classList.remove('show'),200);
        SFX.startAmbient();                 // 视频全程铺乐
        SFX.setAmbientSpeed(0.4);
      }).catch(()=>{ m.machine.transition('walk'); });
      // 到台前 0.5s 音量渐出（兼容带音轨视频）
      v.addEventListener('timeupdate',()=>{
        const remain=v.duration-v.currentTime;
        if(remain<0.5&&remain>0){ try{ v.volume=Math.max(0,remain/0.5); }catch(e){} }
      });
    }
  },
  walk:{
    enter(m){
      $('rainGL').style.display='none';
      m.rain.stop();
      // 视频渐黑 0.3s 后显走廊（消除硬切）
      $('rainVideoStage').style.transition='opacity .3s';
      $('rainVideoStage').style.opacity='0';
      setTimeout(()=>{
        $('rainVideoStage').style.display='none';
        $('rainVideoStage').style.opacity='1';
        $('rainLetterStage').style.display='block';
        m.letter.setPrize(m.prize.name,m.prize.emoji,m.prize.tier);
        m.letter.show();
        SFX.roar();                          // 启动轰鸣
        m.letter.onSpeed=sp=>SFX.setAmbientSpeed(sp/2.2);
        m.letter.onSpotStart=()=>SFX.buzz();
        m.letter.onSpotFull=()=>SFX.snap();
        setTimeout(()=>{
          m.letter.startWalk();
          m._waitWalkDone();
        },400);
      },300);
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
    if(st&&st.enter) st.enter(this.host,payload);
    if(this.host.onPhase) this.host.onPhase(to);
  }
}
export {Machine,STATES,$};
