/* ============================================================
   core/prize.js — 定奖层（唯一职责：把配置层的抽奖结果交给状态机）
   规则见 core/config.js 的 Config.draw()：
     - 概率 = weight × stock（库存权重综合）
     - 库存为 0 的奖品不参与抽奖，抽中后扣 1 库存
     - 奖池按 grade 四档过滤（0=惩罚 1=小奖 2=中奖 3=大奖），
       由设置面板勾选（host.grades）；switched/auto 仍排除惩罚档
     - tier 四档：penalty(grade 0) / normal(1) / plus(2) / premium(3)
   ============================================================ */
import { Config, gradeOf } from './config.js?v=101';

const Prize={
  /** @param {{banPenalty?:boolean, switched?:boolean, grades?:boolean[]}} opts
      grades = [含惩罚, 含小奖, 含中奖, 含大奖]（设置面板勾选态） */
  draw({banPenalty=false,switched=false,grades=null}={}){
    // 设置面板勾选 → 奖池过滤。默认全档开放（未配置时与旧行为一致）
    let g=grades;
    if(!g){
      // 没有面板配置时退回旧语义：banPenalty/switched 只排惩罚档（grade 0）
      g=[!banPenalty&&!switched, true, true, true];
    }else if(banPenalty||switched){
      // 两者叠加：在面板勾选基础上再排除惩罚档
      g=[false, !!g[1], !!g[2], !!g[3]];
    }
    const p=Config.draw({grades:g});
    if(p) return p;
    // 奖池为空（勾选全关/库存耗尽）→ 兜底「谢谢参与」（非惩罚，不占库存）
    return {name:'谢谢参与',weight:1,stock:0,isPenalty:false,grade:1,tier:'normal'};
  },

  /** 必中惩罚（调试开关用）：只从惩罚档里抽（仍扣库存）。
      惩罚池为空（库存耗尽）时返回 null → 调用方走兜底。 */
  drawPenalty(){
    const p=Config.drawPenalty();
    if(p) return p;
    // 惩罚库存也耗尽 → 用配置里第一个惩罚档项的名字做兜底（调试工具不该「失效」
    // 也不该显示与配置无关的硬编码名）
    const anyPenalty=Config.prizes.find(x=>gradeOf(x)===0);
    return {name:anyPenalty?anyPenalty.name:'扣除 5 元权益',
      weight:1,stock:0,isPenalty:true,grade:0,tier:'penalty'};
  }
};
export { Prize, gradeOf };
