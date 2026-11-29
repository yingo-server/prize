/* ============================================================
   state/actions.js — 动作层（唯一职责：用户输入 → 状态机转移）
   点击语义：rain 态点红包=选中；focus 态点原红包=撕开/点其他=切换/点空=提示
   ============================================================ */
import { SFX } from '../core/sfx.js?v=100';
import { Prize } from '../core/prize.js?v=100';
import { $ } from './machine.js?v=100';
import { Config } from '../core/config.js?v=100';

const Actions={
  /** rain 态点击红包 */
  pickEnvelope(host,clientX,clientY){
    if(host.phase!=='rain'&&host.phase!=='focus') return;
    const result=host.rain.pick(clientX,clientY);
    if(!result){
      // 未命中任何红包：focus 态给出切换提示（不撕开），rain 态忽略
      if(host.phase==='focus'){
        clearTimeout(host._tearTimer);
        $('rainHint').textContent='点其他红包切换';
        host._tearTimer=setTimeout(()=>{ if(host.phase==='focus') Actions.tear(host); },3500);
      }
      return;
    }
    if(host.phase==='rain'){
      // 首次选中
      SFX.pop();
      host.machine.transition('focus');
      return;
    }
    if(host.phase==='focus'){
      clearTimeout(host._tearTimer);
      if(result==='switch'){
        SFX.whoosh();
        $('rainHint').textContent='再点一下拆开';
        host._tearTimer=setTimeout(()=>{
          if(host.phase==='focus') Actions.tear(host);
        },3500);
      }else if(result==='picked'){
        Actions.tear(host);                // 点原红包=确认撕开
      }else{
        // 点空白：提示不撕开
        $('rainHint').textContent='点其他红包切换';
        host._tearTimer=setTimeout(()=>{
          if(host.phase==='focus') Actions.tear(host);
        },3500);
      }
    }
  },
  /** 撕开：定奖（切换后门在此生效）+ 进视频
      关键：video.play() 必须发生在用户手势的同一个任务里。
      一旦 await（Config.ready）跨过微任务边界，手势许可即失效 → NotAllowedError。
      故：手势内同步「预热」视频解锁（muted 静音播放再暂停，保留解锁状态），
          定奖放到 await 之后，视频正式播放仍在后续任务中但音频已解锁。 */
  async tear(host){
    if(host.phase!=='focus') return;
    if(host._tearing) return;
    host._tearing=true;
    clearTimeout(host._tearTimer);
    host.machine.transition('tearing');
    $('rainHint').textContent='';
    SFX.pop();

    // ① 手势内同步解锁视频（静音起播再暂停，解锁状态保留）
    Actions.unlockVideo();
    // ② 手势内同步恢复 AudioContext（同样受手势限制）
    SFX.ac();

    await Config.load();                    // 配置竞态兜底（Promise 缓存，真实等待）
    host.switchCount=host.rain.switchCount||0;
    host.prize=Prize.draw({banPenalty:host.banPenalty,switched:host.switchCount>0});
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
    this._unlockDone=true;
    let tmp=null;
    try{
      tmp=document.createElement('video');
      tmp.src=v.currentSrc||v.src;
      tmp.muted=false;      // 非静音才算「有声播放」
      tmp.volume=0;         // 此刻无声
      tmp.playsInline=true;
      tmp.setAttribute('playsinline','');
      const p=tmp.play();
      const cleanup=()=>{ try{ tmp.pause(); tmp.removeAttribute('src'); tmp.load(); }catch(e){} };
      if(p&&p.then) p.then(()=>{ setTimeout(cleanup,120); }).catch(()=>{ cleanup(); });
      else setTimeout(cleanup,150);
    }catch(e){}
    // 正式元素保持干净：非静音、正常音量
    v.muted=false;
    v.volume=1;
  },
  /** 证书阶段点击 → 重开 */
  tapLetter(host){
    if(host.phase==='letter') Actions.restart(host);
    else if(host.phase==='walk'){
      $('letterHint').textContent='请稍候…';
      clearTimeout(host._hintTimer);
      host._hintTimer=setTimeout(()=>$('letterHint').textContent='',800);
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
    $('rainDim').classList.remove('show');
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
