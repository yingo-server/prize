/* ============================================================
   core/prize.js — 定奖层（唯一职责：按规则抽出一个奖品）
   规则：banPenalty 或 switched（切换过一次）时排除惩罚项；
        非惩罚且 weight<=15 标记 tier='premium'（大额奖，灯光变色）
   ============================================================ */
import { Config } from './config.js?v=100';

const Prize={
  /** @param {{banPenalty?:boolean, switched?:boolean}} opts */
  draw({banPenalty=false,switched=false}={}){
    const all=Config.prizes;
    const pool=all.filter(p=>!(p.isPenalty&&(banPenalty||switched)));
    const src=pool.length?pool:all.filter(p=>!p.isPenalty);
    if(!src.length) return {...all[0],tier:'normal'};
    let r=Math.random()*src.reduce((s,p)=>s+p.weight,0);
    for(const p of src){
      r-=p.weight;
      if(r<=0){
        return {...p,tier:(!p.isPenalty&&p.weight<=15)?'premium':'normal'};
      }
    }
    const last=src[src.length-1];
    return {...last,tier:(!last.isPenalty&&last.weight<=15)?'premium':'normal'};
  }
};
export {Prize};
