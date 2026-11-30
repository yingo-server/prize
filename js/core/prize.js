/* ============================================================
   core/prize.js — 定奖层（唯一职责：把配置层的抽奖结果交给状态机）
   规则见 core/config.js 的 Config.draw()：
     - 概率 = weight × stock（库存权重综合）
     - 库存为 0 的奖品不参与抽奖，抽中后扣 1 库存
     - banPenalty（设置/自动撕开）或 switched（切换过红包）→ 排除惩罚项
     - tier 三档：penalty / premium(weight<=15) / normal
   ============================================================ */
import { Config } from './config.js?v=100';

const Prize={
  /** @param {{banPenalty?:boolean, switched?:boolean}} opts */
  draw({banPenalty=false,switched=false}={}){
    const p=Config.draw(banPenalty||switched);
    if(p) return p;
    // 库存全部耗尽 → 兜底一个「谢谢参与」（非惩罚，不占库存）
    return {name:'谢谢参与',weight:1,stock:0,isPenalty:false,tier:'normal'};
  },

  /** 必中惩罚（调试开关用）：只从惩罚项里抽（仍扣库存）。
      惩罚池为空（库存耗尽）时返回 null → 调用方走兜底。 */
  drawPenalty(){
    const p=Config.drawPenalty();
    if(p) return p;
    // 惩罚库存也耗尽 → 用配置里第一个惩罚项的名字做兜底（调试工具不该「失效」
    // 也不该显示与配置无关的硬编码名）
    const anyPenalty=Config.prizes.find(x=>x.isPenalty);
    return {name:anyPenalty?anyPenalty.name:'扣除 5 元权益',
      weight:1,stock:0,isPenalty:true,tier:'penalty'};
  }
};
export {Prize};
