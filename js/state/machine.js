/* ============================================================
   state/machine.js — 状态机层（唯一职责：阶段流转与守卫）
   状态：rain → focus → video → walk → letter → (restart→rain)
   所有转移通过 transition(to) 统一入口，附带进入动作
   ============================================================ */
import { SFX } from '../core/sfx.js?v=100';
import { Prize } from '../core/prize.js?v=100';
import { Config } from '../core/config.js?v=100';
import { Actions } from './actions.js?v=100';
import { $ } from './dom.js?v=100';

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
      // 记录进入时刻（双击防抖用）
      m._focusAt=performance.now();
      // 统一倒计时：8 秒 + 可见倒计时文案（用户能看到截止线）
      // 超时也必须走 tear()（定奖）—— 直接跳 video 会让 prize 为 null，
      // 证书上出现 undefined，且切换后门失效
      // 注意：直接调 Actions（状态机层 → 动作层，单向），
      // 不要依赖宿主提供方法 —— 那是隐式契约，换个 host 就崩
      Actions.armTearTimer(8000,m);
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
      // 横屏提示：仅竖屏时显示（横屏本身就更适配 1280x720 素材）
      const tip=$('rotateTip');
      tip.classList.remove('hidden');
      tip.style.display=innerWidth>innerHeight?'none':'flex';
      // 提示关闭后，若视频还没在播，把「点一下播放」顶上来，
      // 否则用户关掉提示就不知道还需要点一下
      tip.addEventListener('click',()=>{
        setTimeout(()=>{
          if(m.phase==='video'&&v.paused&&!$('rainHint').textContent){
            $('rainHint').textContent='点一下播放';
          }
        },60);
      },{once:true});
      const v=$('rainVideo');
      // 先解绑上一轮的 onended —— 上一轮视频结束会触发 transition('walk')，
      // 若残留则本轮刚开始就被跳过（流程错乱）
      v.onended=null;
      // currentTime 在元数据未就绪时抛 InvalidStateError，会中断整个 enter()
      // → 后续 play() 永不执行（无画面无声）。必须包 try，且在 canplay 后再定位。
      try{ v.currentTime=0; }catch(e){}
      v.volume=1;
      if(v.readyState<1){
        // 元数据未就绪：等它就绪再统一起播
        v.addEventListener('loadedmetadata',()=>{
          try{ v.currentTime=0; }catch(e){}
          v.muted=false; v.volume=1;
          const p=v.play();
          if(p&&p.catch) p.catch(()=>{});
        },{once:true});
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
      v.onended=()=>m.machine.transition('walk');
      // 已在 tear 的用户手势内解锁（muted=false 已建立有声播放权限）。
      // 此处若仍失败则重试一次；绝不改成 muted=true —— 那会让视频彻底无声。
      v.muted=false;
      v.volume=1;
      const showIt=()=>{ v.style.opacity='1'; };
      // 自动播放被拒时（Android WebView 默认 mediaPlaybackRequiresUserGesture）：
      // 展示「点一下播放」提示，把播放交给用户的下一次手势（可信事件必成功）。
      // 不能静默跳过 —— 视频是流程的核心环节。
      const needGesture=()=>{
        $('rainHint').textContent='点一下播放';
        let done=false;
        const onTap=()=>{
          // 阶段守卫：removeEventListener 只能阻止后续事件，
          // 无法撤销已进入队列的回调
          if(done||m.phase!=='video') return;
          done=true;
          $('rainHint').textContent='';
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
          $('rainHint').textContent='';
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
      // 清理「点一下播放」的辅助监听与兜底定时器
      if(m._videoAssistHandler){
        $('rainVideoStage').removeEventListener('pointerdown',m._videoAssistHandler,true);
        m._videoAssistHandler=null;
      }
      clearTimeout(m._videoAssistTimer);
      clearTimeout(m._videoRetryTimer);
      m._videoRetryTimer=null;
      $('rotateTip').classList.add('hidden');
      $('rotateTip').style.display='none';
      $('rainVideoStage').style.zIndex='52';
      $('rainVideoStage').style.opacity='1';
      m.letter.setPrize(m.prize.name,m.prize.emoji,m.prize.tier);
      m.letter.show();
      SFX.roar();                            // 启动轰鸣
      SFX.startAmbient();                     // 走廊段恢复铺乐
      SFX.setAmbientGain(0.6);
      m.letter.onSpeed=sp=>SFX.setAmbientSpeed(sp/2.2);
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
      // 清掉 walk 阶段残留的「请稍候…」定时器，避免它抹掉本阶段的恭喜文案
      clearTimeout(m._hintTimer);
      // 本阶段的提示走 letterHint，rainHint 必须清空
      // （否则两层提示同时显示，用户看到重复且矛盾的文字）
      $('rainHint').textContent='';
      // 不用 snap：射灯全亮时（e>0.92）已经响过一次 snap，
      // 背靠背两次高频噪声像「卡壳」。这里用上行三音的 arrive 更合适。
      SFX.arrive();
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
