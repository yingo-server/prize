/* ============================================================
   state/machine.js — 状态机层（唯一职责：阶段流转与守卫）
   状态：rain → focus → video → walk → letter → (restart→rain)
   所有转移通过 transition(to) 统一入口，附带进入动作
   ============================================================ */
import { SFX } from '../core/sfx.js?v=101';
import { Actions } from './actions.js?v=101';
import { $ } from './dom.js?v=101';

/* 状态表：进入动作集中管理 */
const STATES={
  rain:{
    enter(m){
      $('rainGL').style.display='';
      $('rainVideoStage').style.display='none';
      $('rainLetterStage').style.display='none';
      m.rain.start();
    }
  },
  focus:{
    enter(m,payload){
      // 记录进入时刻（双击防抖用）
      m._focusAt=performance.now();
      // 统一倒计时：8 秒（无提示文字，纯后台计时，用户主动切换则取消）
      // 超时也必须走 tear()（定奖）—— 直接跳 video 会让 prize 为 null，
      // 证书上出现 undefined，且切换后门失效
      // 注意：直接调 Actions（状态机层 → 动作层，单向），
      // 不要依赖宿主提供方法 —— 那是隐式契约，换个 host 就崩
      Actions.armTearTimer(8000,m);
    }
  },
  tearing:{ enter(){} },   // 过渡态：只做定奖，无舞台动作
  video:{
    enter(m){
      $('rainVideoStage').style.display='block';
      const v=$('rainVideo');
      // 先解绑上一轮的 onended —— 上一轮视频结束会触发 transition('walk')，
      // 若残留则本轮刚开始就被跳过（流程错乱）
      v.onended=null;
      // currentTime 在元数据未就绪时抛 InvalidStateError，会中断整个 enter()
      // → 后续 play() 永不执行（无画面无声）。必须包 try，且在 canplay 后再定位。
      try{ v.currentTime=0; }catch(e){}
      v.volume=1;
      if(v.readyState<1){
        /* 元数据未就绪：注册 loadedmetadata 后**直接走下方通用播放流程**之外的
           专用路径并 return —— 若继续执行下方的无条件 play()，会形成双播放
           路径竞态（loadedmetadata 回调与主流程的 retry/needGesture 并存），
           可能出现「已起播仍弹手势提示层」或兜底定时器抖动。 */
        v.addEventListener('loadedmetadata',()=>{
          if(m.phase!=='video') return;          // 阶段守卫
          try{ v.currentTime=0; }catch(e){}
          v.muted=false; v.volume=1;
          const p=v.play();
          if(p&&p.then){
            p.then(()=>{ v.style.opacity='1'; }).catch(()=>{ m.machine.transition('walk'); });
          }
        },{once:true});
        // 就绪前的 UI 状态（元素可见、舞台不透明）保持一致，但不启动播放
        v.style.transition='none';
        v.style.opacity='1';
        $('rainVideoStage').style.opacity='1';
        $('rainVideoStage').style.zIndex='54';
        return;
      }
      // 视频元素立即完全可见（不做淡入 —— 淡入期间会露出下层，形成「闪现/闪黑」）
      v.style.transition='none';
      v.style.opacity='1';
      // 舞台层不透明、不透明色，直接盖住红包雨（无中间态）
      $('rainVideoStage').style.opacity='1';
      $('rainVideoStage').style.zIndex='54';
      /* 视频阶段**完全停止 ambient**：
         视频原声本身很轻（实测 mean -23.4dB / max -9.4dB），
         再叠加 WebAudio 铺乐就会被盖住 —— 这正是用户报告的
         「视频声音被 WebAudio 覆盖」。让原声独占，走廊段再恢复铺乐。 */
      SFX.stopAmbient();
      SFX.setAmbientGain(0);
      /* 惩罚奖：视频**倒放** + 惩罚音乐（不是无声跳过，是明确的「倒退」信号）
         HTMLMediaElement 不支持倒放，需手动递减 currentTime。
         倒放时元素静音（倒放音频是刺耳的噪声），只保留音乐与惩罚音。 */
      if(m.prize&&m.prize.tier==='penalty'){
        v.muted=true;
        // 惩罚段要有音乐（ambient 用更暗的调），不能只有惩罚音
        SFX.setAmbientDark(true);
        SFX.startAmbient();
        SFX.setAmbientSpeed(0.25);
        SFX.setAmbientGain(0.35);
        SFX.punish();
        let ct=v.duration||6;
        const step=()=>{
          if(m.phase!=='video') return;
          ct-=0.05*1.0;                       // 倒放速度（每 50ms 回退 0.05s）
          if(ct<=0){ ct=0; m.machine.transition('walk'); return; }
          try{ v.currentTime=ct; }catch(e){}
          m._revTimer=setTimeout(step,50);
        };
        /* 倒放不依赖 play() 成功：
           HTMLMediaElement 只要 readyState>=1 就能 seek currentTime，
           即使 play() 被自动播放策略拒绝也能逐帧倒退显示画面。
           这样惩罚倒放在任何环境下都能看到，不会静默跳过。 */
        try{ v.play().catch(()=>{}); }catch(e){}
        m._revTimer=setTimeout(step,50);   // 首次 timer 也纳入，离开 video 时可清理
        return;
      }
      v.onended=()=>m.machine.transition('walk');
      // 已在 tear 的用户手势内解锁（muted=false 已建立有声播放权限）。
      // 此处若仍失败则重试一次；绝不改成 muted=true —— 那会让视频彻底无声。
      v.muted=false;
      v.volume=1;
      const showIt=()=>{ v.style.opacity='1'; };
      // 自动播放被拒时（Android WebView 默认 mediaPlaybackRequiresUserGesture）：
      // 自动播放被拒：等待下一次手势直接 play（可信事件必成功），不静默跳过。
      const needGesture=()=>{
          let done=false;
        const onTap=()=>{
          // 阶段守卫：removeEventListener 只能阻止后续事件，
          // 无法撤销已进入队列的回调
          if(done||m.phase!=='video') return;
          done=true;
              v.muted=false; v.volume=1;
          const p=v.play();
          if(p&&p.then) p.then(showIt).catch(()=>{ m.machine.transition('walk'); });
          else showIt();
          $('rainVideoStage').removeEventListener('pointerdown',onTap,true);
          clearTimeout(fallbackTimer);
          m._videoAssistHandler=null;
        };
        $('rainVideoStage').addEventListener('pointerdown',onTap,true);
        // 存到 host 以便离开 video 时清理 —— 否则切后台回来，
        // 兜底定时器会在走廊阶段触发 v.play()（视频突然在走廊里出声/出画面）
        m._videoAssistHandler=onTap;
        // 兜底：4 秒内用户没点 → 静默播放（至少要有画面），再不行才跳过
        const fallbackTimer=setTimeout(()=>{
          if(done) return;
          done=true;
              $('rainVideoStage').removeEventListener('pointerdown',onTap,true);
          m._videoAssistHandler=null;
          // 阶段守卫：已离开 video 就不该再播放
          if(m.phase!=='video') return;
          try{ v.muted=true; }catch(e){}          // 退而求其次：静音但有画面
          const p=v.play();
          if(p&&p.then) p.then(showIt).catch(()=>{ m.machine.transition('walk'); });
          else showIt();
        },4000);
        m._videoAssistTimer=fallbackTimer;
      };
      v.play().then(showIt).catch(()=>{
        // 重试定时器必须带阶段守卫 + 可清理：
        // 否则切后台/超时进 walk 后，120ms 到点仍会 play() → 走廊里视频突然出声
        const retryTimer=setTimeout(()=>{
          m._videoRetryTimer=null;
          if(m.phase!=='video') return;
          v.muted=false; v.volume=1;
          v.play().then(showIt).catch(()=>{
            if(m.phase==='video') needGesture();
          });
        },120);
        m._videoRetryTimer=retryTimer;
      });
      // 到台前 0.5s 音量渐出
      // 监听器必须去重：每次进入 video 都 addEventListener 会随轮次累积，
      // 旧闭包仍在改 volume → 音量错乱
      if(m._videoTimeHandler) v.removeEventListener('timeupdate',m._videoTimeHandler);
      m._videoTimeHandler=()=>{
        const remain=v.duration-v.currentTime;
        if(remain<0.5&&remain>0){ try{ v.volume=Math.max(0,remain/0.5); }catch(e){} }
        else if(remain<=0){ try{ v.volume=1; }catch(e){} }
      };
      v.addEventListener('timeupdate',m._videoTimeHandler);
    }
  },
  walk:{
    enter(m){
      // 交接顺序（避免闪现/黑帧）：
      //   1) 视频层立刻接管（其自身已淡入，铺满黑底）
      //   2) 走廊层淡入 0.35s（黑底上有渐显的走廊，不是硬切）
      //   3) 走廊不透明后再撤视频层；红包 3D 层直到走廊完全就位才隐藏
      // 交接结构（彻底不依赖 CSS 过渡 —— 后台标签会暂停 transition，过渡停在中间态=黑帧）：
      //   1) 走廊层立即完全不透明、置于顶层
      //   2) 视频层在走廊之下（z 52）→ 走廊盖住视频，不存在中间态
      //   3) 下一帧直接撤掉视频层与红包层
      $('rainLetterStage').style.opacity='1';
      $('rainLetterStage').style.zIndex='56';
      $('rainLetterStage').style.display='block';
      // 离开 video 必须暂停：否则视频原声会在走廊阶段继续播（声音打架）
      const vv=$('rainVideo');
      try{ vv.pause(); }catch(e){}
      vv.onended=null;
      // 清理视频辅助监听与兜底定时器
      if(m._videoAssistHandler){
        $('rainVideoStage').removeEventListener('pointerdown',m._videoAssistHandler,true);
        m._videoAssistHandler=null;
      }
      clearTimeout(m._videoAssistTimer);
      clearTimeout(m._videoRetryTimer);
      clearTimeout(m._revTimer);
      m._videoRetryTimer=null;
      m._revTimer=null;
      $('rainVideoStage').style.zIndex='52';
      $('rainVideoStage').style.opacity='1';
      if(typeof m.ensureLetter==='function') m.ensureLetter();
      m.letter.setPrize(m.prize.name,m.prize.emoji,m.prize.tier);
      m.letter.show();
      SFX.roar();                            // 启动轰鸣
      const isPenalty=m.prize&&m.prize.tier==='penalty';
      SFX.setAmbientDark(isPenalty);          // 惩罚 → 小调音阶（阴森）
      if(isPenalty){
        // 惩罚走廊：恐怖音景（心跳+耳语+刮擦），ambient 仅作底噪
        SFX.setAmbientGain(0.2);
        SFX.startAmbient();
        SFX.startHorror();
        SFX.startHorrorSub();
        m.letter.onSpeed=sp=>SFX.setHorrorTension(sp/2.2);
      }else{
        SFX.startAmbient();                      // 走廊段恢复铺乐
        SFX.setAmbientGain(0.6);
      }
      m.letter.onSpotStart=()=>SFX.buzz();
      m.letter.onSpotFull=()=>SFX.snap();
      // 直接撤层，不用 opacity 过渡（避免停在半透明中间态）
      setTimeout(()=>{
        $('rainVideoStage').style.display='none';
        $('rainGL').style.display='none';    // 走廊已完全接管后才隐藏红包层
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
      // 清掉 walk 阶段的残留定时器
      clearTimeout(m._hintTimer);
      // 不用 snap：射灯全亮时（e>0.92）已经响过一次 snap，
      // 背靠背两次高频噪声像「卡壳」。这里用上行三音的 arrive 更合适。
      SFX.arrive();
      // 证书最终画面已稳定，保留最后一帧并停止 GPU 工作；重开时再重建。
      if(m.letter) m.letter.hide();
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
