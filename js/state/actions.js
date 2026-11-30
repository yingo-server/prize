/* ============================================================
   state/actions.js — 动作层（唯一职责：用户输入 → 状态机转移）
   点击语义：rain 态点红包=选中；focus 态点原红包=撕开/点其他=切换/点空=提示
   ============================================================ */
import { SFX } from '../core/sfx.js?v=100';
import { Prize } from '../core/prize.js?v=100';
import { $ } from './dom.js?v=100';
import { Config } from '../core/config.js?v=100';

const Actions={
  /** rain 态点击红包 */
  pickEnvelope(host,clientX,clientY){
    if(host.phase!=='rain'&&host.phase!=='focus') return;
    const result=host.rain.pick(clientX,clientY);
    if(host.phase==='rain'){
      // 任何「命中」都进 focus（不只 'new'/'switch'：
      // pick() 的契约随实现可能变化，过于严格的判断会静默吞掉用户的点击）
      if(result){
        SFX.pop();
        host.machine.transition('focus');
      }
      return;
    }
    if(!result){
      // 点空白：只提示，不重置倒计时（否则用户可无限拖延），
      // 也不伪装成「已切换」（否则文案是假承诺）
      if(host.phase==='focus'){
        $('rainHint').textContent='点其他红包切换';
        SFX.click();          // 给可感知反馈，否则用户以为「点了没反应」
      }
      return;
    }
    // focus 态：显式分派（不靠 phase 反推 result 语义）
    // 双击防抖：只拦「距上一次点击 < 300ms 的连续点击」。
    // 不能用「进入 focus 后 N 毫秒内」——那会吞掉用户认真点击拆开的操作。
    const now=performance.now();
    if(result==='picked'&&now-(host._lastPickAt||0)<300) return;
    host._lastPickAt=now;
    if(result==='switch'){
      SFX.whoosh();
      $('rainHint').textContent='已切换 · 点它拆开';
      // 用户已主动切换 → 取消自动撕开，由用户自己确认（用户表达了「我在挑」）
      Actions.armTearTimer(0,host);
    }else if(result==='picked'){
      Actions.tear(host);                // 点原红包=确认撕开
    }else if(result==='new'){
      // focus 态返回 'new' = picked 因 resize 丢失的幽灵态：
      // 视觉上切换了红包 → 必须伴随后门计数，否则用户以为切换了却仍可能中惩罚
      SFX.whoosh();
      $('rainHint').textContent='已切换 · 点它拆开';
      host.rain.switchCount=(host.rain.switchCount||0)+1;
      Actions.armTearTimer(0,host);
    }
  },

  /** 统一管理自动撕开倒计时
      ms=0 表示取消自动撕开（用户已主动切换，改由用户自己确认）
      否则显示可感知的倒计时文案 —— 截止线可见，消除「突然撕开」 */
  armTearTimer(ms,host){
    clearTimeout(host._tearTimer);
    clearInterval(host._countTimer);
    host._tearTimer=null;host._countTimer=null;
    if(!ms) return;
    const deadline=performance.now()+ms;
    const hint=$('rainHint');
    host._countTimer=setInterval(()=>{
      if(host.phase!=='focus'){ clearInterval(host._countTimer); return; }
      const s=Math.max(0,Math.ceil((deadline-performance.now())/1000));
      hint.textContent=`再点一下拆开 · ${s}s`;
    },250);
    host._tearTimer=setTimeout(()=>{
      clearInterval(host._countTimer);
      if(host.phase!=='focus') return;
      // 走宿主的 tear 钩子（宿主可覆写），不要直接调 Actions.tear ——
      // 否则会绕过宿主的拦截逻辑，测试 mock 也无法观测
      if(typeof host.tear==='function') host.tear({auto:true});
      else Actions.tear(host,{auto:true});
    },ms);
  },
  /** 撕开：定奖（切换后门在此生效）+ 进视频
      关键：video.play() 必须发生在用户手势的同一个任务里。
      一旦 await（Config.ready）跨过微任务边界，手势许可即失效 → NotAllowedError。
      故：手势内同步「预热」视频解锁（muted 静音播放再暂停，保留解锁状态），
          定奖放到 await 之后，视频正式播放仍在后续任务中但音频已解锁。 */
  async tear(host,{auto=false}={}){
    if(host.phase!=='focus') return;
    if(host._tearing) return;
    host._tearing=true;
    clearTimeout(host._tearTimer);
    clearInterval(host._countTimer);
    host.machine.transition('tearing');
    $('rainHint').textContent='';
    SFX.pop();

    // ① 手势内同步解锁视频（必须在此处做：这是用户真正交互的时刻，
    //    且此时视频文件大概率已就绪；页面加载时的首次 pointerdown 可能
    //    发生在视频加载完成之前，play() 会因无数据而失败）
    Actions.unlockVideo();
    // ② 手势内同步恢复 AudioContext（同样受手势限制）
    SFX.ac();

    await Config.load();                    // 配置竞态兜底（Promise 缓存，真实等待）
    // 切换计数以 3D 场景为准（host.switchCount 只是镜像）。
    // 用 Math.max 而非直接赋值，避免某条路径把计数覆盖成 0。
    host.switchCount=Math.max(host.switchCount||0,host.rain.switchCount||0);
    // auto=true 表示用户没主动确认就被自动撕开 → 按「未同意赌局」处理，排除惩罚
    host.prize=Prize.draw({
      banPenalty:host.banPenalty||auto,
      switched:host.switchCount>0
    });
    // 注意：这里不再补第二个 pop —— tear 开头已播过，
    // 两个 320→80Hz 正弦同相位叠加 ≈ +6dB 爆音
    setTimeout(()=>host.machine.transition('video'),350);
  },

  /** 在用户手势内调用：解锁「有声视频播放」权限
      业界可靠做法：用**独立的临时 video 元素**起播一次（有声、volume=0），
      解锁后立刻销毁。好处：
        1) 不污染正式元素的 muted/volume/play 状态（不会把音量留在 0）
        2) 不存在「解锁用的 pause 把正式播放打断」的竞态
        3) 正式元素在 video 态只需普通 play()
      注：解锁必须是 muted=false —— 浏览器只把「有声播放」记为解锁。
          volume=0 保证此刻无声。 */
  unlockVideo(){
    const v=document.getElementById('rainVideo');
    if(!v) return;
    if(this._unlockDone) return;
    // 元数据未就绪时 play() 必定失败（无数据可播）→ 不锁定，
    // 允许后续手势重试。同时主动触发预加载，提高下次成功率。
    if(v.readyState<1){
      try{ v.preload='auto'; v.load(); }catch(e){}
      return;
    }
    this._unlockDone=true;
    /* 必须在**正式元素**上解锁。
       Chrome 的自动播放解锁是按元素记录的（MediaElement::OnUserGesture 只
       作用于被播放的那个元素）—— 用临时 video 元素解锁**不会**传递给
       正式视频，正式元素仍然处于「需要用户手势」状态 → 真机上表现为
       视频无法播放或只能静音播放。
       做法：在手势内让正式元素以 muted=false 起播（volume=0 保证此刻无声），
       不 pause（pause 不会撤销已获得的权限），300ms 后恢复 volume=1。 */
    try{
      v.muted=false;          // 非静音才算「有声播放」
      v.volume=0;             // 此刻无声
      try{ v.currentTime=0; }catch(e){}
      const p=v.play();
      if(p&&p.then) p.then(()=>{
        /* 立刻暂停：解锁状态（用户手势许可）已经建立，
           pause 不会撤销它。但**必须**暂停 ——
           否则这一路播放会：
             1) 持续发声（volume 稍后被保险逻辑恢复成 1 → 用户在红包雨阶段
                就听到视频声 = 「播放冲突」）
             2) 播放到结尾触发 onended → 流程被提前跳过
           同时立刻 seek 回 0，避免 video 态从中间开始播。 */
        try{ v.pause(); v.currentTime=0; }catch(e){}
      }).catch(()=>{ this._unlockDone=false; });
      else { try{ v.pause(); }catch(e){} this._unlockDone=true; }
      // 解锁期间不出声：volume=0 已设置，300ms 后恢复为 1
    }catch(e){ this._unlockDone=false; }
    // 保险：无论 Promise 是否 settle，300ms 后必须把音量恢复为 1，
    // 否则 volume 永久停在 0 → 视频「有画面没声音」。
    // 注意：此时播放已暂停，恢复音量不会漏音。
    setTimeout(()=>{ v.volume=1; v.muted=false; },300);
  },
  /** 证书阶段点击 → 重开 */
  tapLetter(host){
    if(host.phase==='letter') Actions.restart(host);
    else if(host.phase==='walk'){
      clearTimeout(host._hintTimer);
      $('letterHint').textContent='请稍候…';
      // 阶段守卫：只在仍在 walk 时清空。
      // 否则走廊在 800ms 内走完时，旧定时器会把 letter 阶段的「恭喜」文案抹掉
      host._hintTimer=setTimeout(()=>{
        if(host.phase==='walk') $('letterHint').textContent='';
      },800);
    }
  },
  restart(host){
    host._tearing=false;
    host.prize=null;
    // 清理跨轮次残留：定时器 + 视频播放状态（P0-7）
    clearTimeout(host._tearTimer);
    clearTimeout(host._hintTimer);
    const v=$('rainVideo');
    try{ v.pause(); }catch(e){}
    v.onended=null; v.muted=false; v.volume=1;
    host.machine.transition('rain');
    SFX.stopAll();
    SFX.setAmbientGain(1);
    host.switchCount=0;
    // 必须同时清 3D 场景的计数，否则「切换保底」会跨局累积
    // → 第二局起无论是否切换都排除惩罚项，概率模型被静默改写
    host.rain.switchCount=0;
    host.rain.focusing=false;host.rain.picked=null;host.rain.focusT=0;
    host.rain.camera.position.z=7;
    host.rain.camera.lookAt(0,0,0);
    host.rain._buildRain();
    host.rain.start();
    host.letter.hide();
    host.letter.onWalkDone=null;
    host.letter.onSpeed=null;
    host.letter.onSpotStart=null;
    host.letter.onSpotFull=null;
    $('rainLetterStage').style.display='none';
    $('rainLetterStage').style.opacity='1';
    $('rainVideoStage').style.display='none';
    $('rainVideoStage').style.opacity='1';
    $('rainGL').style.display='';
    $('rainHint').textContent='点红包';
  },
  /** walk 完成回调 + 兜底 */
  waitWalkDone(host){
    host.letter.onWalkDone=()=>{
      host.machine.transition('letter');
    };
    setTimeout(()=>{
      if(host.phase==='walk'&&!host.letter.walkDone){
        const L=host.letter;
        L.walkT=1;L.walkDone=true;L.walking=false;
        L.camera.position.copy(L.camEnd);
        L.camera.lookAt(0,1.07,-L.LEN+2.8);
        L.spotT=1;L.spotDone=true;L._snapped=true;
        L.spot.intensity=26;L.spot.penumbra=0.92;
        L.spot.position.set(0,3.3,-L.LEN+2.8);
        L.spotTarget.position.set(0,1.06,-L.LEN+2.8);
        L.onSpotStart=null;L.onSpotFull=null;L.onSpeed=null;
        if(L.onWalkDone){ const cb=L.onWalkDone; L.onWalkDone=null; cb(); }
      }
    },6000);
  }
};
export {Actions};
