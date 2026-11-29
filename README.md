# prize · 红包雨

Three.js 3D 抽奖 H5：红包雨 → 拆红包 → 绿幕视频 → 走廊 → 邀请函揭晓奖品。

## 玩法流程

1. **红包雨** — 多列 3D 红包持续流动（奇数列向下、偶数列向上），透视纵深
2. **聚焦** — 点击任意红包，相机 dolly-in 推近，该红包放大居中，其余红包下坠淡出
3. **拆开** — 再次点击，撕开音效 + 画面转黑，播放绿幕动画视频
4. **走廊** — 3D 走廊实景推进：木地板、暗纹墙纸、对称壁灯、匀加速→匀速→匀减速抵达尽头台座
5. **揭晓** — 射灯点亮台面邀请函；点击后邀请函拆开，内页信纸升起展示奖品名

## 技术栈

- **Three.js r160** — 红包雨与走廊共用同一渲染管线（`js/rain3d.js` / `js/corridor.js`）
- **原生 WebAudio** — 点击 / 撕开 / 轰鸣 / 射灯全部实时合成，无音频文件
- **程序化贴图** — 红包封面、墙纸、木地板均用 Canvas 实时绘制
- **无构建** — 原生 ES Module，直接静态托管即可

## 目录结构

```
index.html          页面入口
config.json         奖品配置（运行时 XHR 加载，改奖品零构建）
css/style.css       MD1 风格样式
js/
  rain.js           主流程状态机
  rain3d.js         3D 红包雨场景
  corridor.js       3D 走廊与邀请函场景
  audio.js          WebAudio 音效引擎
  three.module.js   Three.js r160
rain/greenscreen.mp4 绿幕过渡视频
```

## 配置奖品

编辑 `config.json`：

```json
{
  "奖品": [
    { "name": "5 元红包", "weight": 25, "isPenalty": false, "emoji": "💰" }
  ]
}
```

`weight` 为抽取权重，`isPenalty: true` 的项可在设置中禁用。

## 本地预览

因使用 ES Module，需经 HTTP 访问（不能直接 `file://` 打开）：

```bash
python3 -m http.server 8080
# 打开 http://localhost:8080
```

## 部署

静态托管（GitHub Pages / Netlify / 任意 CDN）直接可用，无需构建。视频与 Three.js 均已内置于仓库。
