# prize · 红包雨

Three.js 3D 沉浸式抽奖 H5：**红包雨 → 拆红包 → 过场视频 → 3D 走廊 → 证书/罚单揭晓**。

普通奖走暖金灯光 + 获奖证书；惩罚奖走**血红恐怖走廊**（血泪眼睛贴片、地板血印、心跳音景、视频倒放）。

## 玩法流程

1. **红包雨** — 4~8 列 3D 红包流动（奇列↓偶列↑），三层纵深，点击任意红包
2. **聚焦** — 相机 dolly-in 推近，其余红包退到背景（缩小但**仍可点击**）
   - 点**其他**红包 = 临时切换（旧红包释放，切换后必不出惩罚奖）
   - 点**原红包** = 确认拆开；8 秒无操作自动拆开
3. **视频** — 过场动画；普通奖原声播放（铺乐全停不打架），惩罚奖**画面倒放** + 惩罚音
4. **走廊** — 5.5 秒推进：光池（4 盏 PointLight 钉在真实壁灯坐标）+ 主光 + 尽头引导光；灯亮节奏随相机曲线超前
5. **揭晓** — 射灯点亮（150→26 回落缓冲），揭晓：
   - 获奖：暖金/品红灯光 + 正式证书（编号 + 日期）
   - 惩罚：血红灯光 + 血泪血印 + **罚单** + 心跳耳语 sub-bass 音景
6. 点击任意处重开，全部状态复位

## 抽奖规则

奖品表在 [`config.yaml`](config.yaml)，数量不限：

```yaml
prizes:
  - name: 谢谢参与
    weight: 50        # 权重
    stock: 999        # 库存（抽中扣 1，0 后退出奖池；-1 = 无限）
    isPenalty: false  # 惩罚奖标记
```

- **概率 = weight × stock 的份额占比**：库存是动态衰减因子，大奖库存少则越来越难中
- **排除惩罚奖**的三个途径：切换过红包（后门）/ 8 秒自动撕开 / 设置面板「禁用惩罚奖」
- **tier 三档**：`penalty`（isPenalty）→ 恐怖走廊；`premium`（weight≤15）→ 品红灯光；`normal` → 暖金
- 排除惩罚时**不扣惩罚库存**；全部库存耗尽兜底「谢谢参与」

**配置工具**：打开 [`dev/yaml-editor.html`](dev/yaml-editor.html) 可视化编辑奖品 → 实时概率预览 → 生成/导入 YAML，粘贴回 `config.yaml` 即生效（无需构建）。

## 设置面板

| 开关 | 说明 |
|---|---|
| 音效 | 全局静音（WebAudio 总线 + 视频元素） |
| 禁用惩罚奖 | 本局排除惩罚项 |
| 跳过视频动画 | 撕开后直接进走廊 |
| 必中惩罚（调试） | 无视上述所有规则，强制抽惩罚项 |

全部开关经 `localStorage` 持久化。

## 技术架构

```
js/
├── core/
│   ├── config.js        YAML 解析 + 加载（XHR，minis:// 下 fetch 不可用）+ 定奖算法
│   ├── prize.js         定奖入口（draw / drawPenalty）+ tier 判定
│   ├── sfx.js           WebAudio 音效总线：ambient 五声音阶/小调、恐怖音景、sub-bass
│   └── texture-cache.js 程序化纹理预编译缓存（3 tier × 3 类，切档只换 map）
├── state/
│   ├── machine.js       五态状态机（rain/focus/video/walk/letter）+ tearing
│   ├── actions.js       输入语义（点击/切换/撕开/重开）+ 视频解锁
│   └── dom.js           $ 助手（打破 machine↔actions 循环依赖）
├── scenes/
│   ├── rain3d.js        红包雨（bg 态可切换、屏幕空间拾取、InstancedMesh）
│   └── corridor.js      走廊（双样条相机、光池、恐怖贴片、证书/罚单绘制）
└── rain.js              装配入口
```

- **Three.js r160**（物理光照单位 + ACESFilmic 色调映射）
- **原生 WebAudio** — 全部音效实时合成，无音频文件
- **程序化贴图** — 红包封面/木地板/墙纸/证书全 Canvas 绘制，按当前奖品档位生成
- **动态加载/卸载** — 首屏只创建红包 WebGL；进入走廊时才构建场景；走廊按 12 米区段动态显隐；重开完整释放走廊 GPU 资源
- **实例化细节** — 红包立体封舌/金封固定 2 次实例化绘制，壁灯金属件按分区实例化
- **无构建** — 原生 ES Module，静态托管即可

## 性能

| 指标 | 数值 |
|---|---|
| 红包雨帧耗时 | ~1.8ms（draw call 14） |
| 走廊帧耗时 | ~2.7~5.3ms（draw call 28~37） |
| 主要手段 | 红包雨关阴影、DPR 上限 1.5、红包双材质分组（40 call）、壁灯底座 InstancedMesh、纹理预编译 |

## 开发与测试

```bash
node dev/tests.mjs       # 主测试套件（59 用例：定奖/配置/状态机/交互）
node dev/tests-yaml.mjs  # YAML + 库存权重模型专项（8 用例）
node dev/server.js 8099  # 本地预览 + 抓帧上传服务
```

## 发布

推 tag `v*` 自动触发 CI（`.github/workflows/release.yml`）：语法检查 → 全量测试 → 打包（剔除 dev/，SOURCE_DATE_EPOCH 可复现）→ GitHub Release。**不在本地构建。**

## 目录结构

```
index.html            页面入口（设置面板：音效/禁惩罚/跳视频/必中惩罚）
config.yaml           奖品名单（权重/库存/惩罚标记，数量不限）
css/style.css         样式（safe-area、reduced-motion、无障碍）
rain/greenscreen.mp4  过场视频（1280×720 H.264+AAC）
dev/
  yaml-editor.html    奖品配置生成器（可视化编辑 → YAML）
  tests.mjs           主测试套件
  tests-yaml.mjs      YAML/库存专项测试
  push_api.py         GitHub Contents API 逐文件推送（网络差时的替代方案）
.github/workflows/release.yml   CI 发布流水线
```
