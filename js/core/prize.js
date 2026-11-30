/* ============================================================
   core/prize.js — 定奖层（唯一职责：按规则抽出一个奖品）
   规则（唯一入口，三档 tier）：
     - isPenalty            → tier='penalty'（血红灯光 + 罚单 + 视频倒放）
     - 非惩罚且 weight<=15  → tier='premium'（品红灯光）
     - 其余                 → tier='normal'（暖金灯光）
     - banPenalty（设置/自动撕开）或 switched（切换过红包）→ 排除惩罚项
   ============================================================ */
import { Config } from './config.js?v=100';

const Prize={
  /** @param {{banPenalty?:boolean, switched?:boolean}} opts */
  draw({banPenalty=false,switched=false}={}){
    const all=Config.prizes;
    const pool=all.filter(p=>!(p.isPenalty&&(banPenalty||switched)));
    const src=pool.length?pool:all.filter(p=>!p.isPenalty);
    /* tier 三档：penalty（惩罚）/ premium（大额）/ normal
       惩罚项必须标 penalty —— 否则射灯/壁灯不会变红，
       「中奖惩罚」在视觉上毫无区别。 */
    const tierOf=p=>p.isPenalty?'penalty':(!p.isPenalty&&p.weight<=15?'premium':'normal');
    if(!src.length){
      // 兜底必须是「非惩罚」语义：回退到 all[0] 可能正是惩罚项，
      // 会违背「切换后必出非惩罚」的承诺
      return {name:'谢谢参与',weight:1,isPenalty:false,tier:'normal'};
    }
    let r=Math.random()*src.reduce((s,p)=>s+p.weight,0);
    for(const p of src){
      r-=p.weight;
      if(r<=0) return {...p,tier:tierOf(p)};
    }
    const last=src[src.length-1];
    return {...last,tier:tierOf(last)};
  }
};
export {Prize};
