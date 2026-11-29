/* ============================================================
   state/actions.js — 动作层（唯一职责：用户输入 → 状态机转移）
   点击语义：rain 态点红包=选中；focus 态点原红包=撕开/点其他=切换/点空=提示
   ============================================================ */
import { SFX } from '../core/sfx.js?v=100';
import { Prize } from '../core/prize.js?v=100';
import { $ } from './machine.js?v=100';

const Actions={
  /** rain 态点击红包 */
  pickEnvelope(host,clientX,clientY){
    if(host.phase!=='rain'&&host.phase!=='focus') return;
    const result=host.rain.pick(clientX,clientY);
    if(!result) return;
    if(host.phase==='rain'){
      // 首次选中
      host.phase='focus';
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
  /** 撕开：定奖（切换后门在此生效）+ 进视频 */
  async tear(host){
    if(host.phase!=='focus') return;
    clearTimeout(host._tearTimer);
    host.phase='tearing';
    $('rainHint').textContent='';
    SFX.pop();
    await Config.ready;                    // 配置竞态兜底
    host.switchCount=host.rain.switchCount||0;
    host.prize=Prize.draw({banPenalty:host.banPenalty,switched:host.switchCount>0});
    SFX.roar;
    setTimeout(()=>host.machine.transition('video'),350);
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
    host.machine.transition('rain');
    SFX.stopAll();
    host.switchCount=0;
    host.rain.focusing=false;host.rain.picked=null;host.rain.focusT=0;
    host.rain.camera.position.z=7;
    host.rain.camera.lookAt(0,0,0);
    host.rain._buildRain();
    host.letter.hide();
    $('rainLetterStage').style.display='none';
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
