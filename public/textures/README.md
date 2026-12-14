# 本地地球贴图（离线可用）

本目录下的三张贴图用于《看懂地球 · 高中地理互动实验室》的 3D 地球，
构建时由 Vite 原样复制到 `dist/textures/`，页面优先加载本地文件，
外网 CDN 仅作为回退源。这样断网状态下首页与实验室也能显示真实地球。

| 文件 | 分辨率 | 用途 | 字节大小 |
| --- | --- | --- | --- |
| `earth-day.jpg` | 2048 × 1024 | 昼面（卫星影像：大陆、海洋、冰盖） | 512,606 |
| `earth-night.png` | 2048 × 1024 | 夜面（城市灯光） | 734,910 |
| `earth-clouds.png` | 1024 × 512 | 云层（灰度/带透明通道） | 260,222 |

## 原始来源

三张图均直接取自 three.js r160 官方示例贴图目录
（`examples/textures/planets/`），下载地址：

- 昼面：<https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_atmos_2048.jpg>
- 夜面：<https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_lights_2048.png>
- 云层：<https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/planets/earth_clouds_1024.png>

## 数据归属与授权

- **昼面 / 云层**：影像数据来自 NASA Visible Earth（Blue Marble 系列卫星合成图），
  经 three.js 示例整理后以贴图形式分发。
- **夜面**：影像数据来自 NASA Earth Observatory 的 “Earth at Night” 城市灯光合成图，
  经 three.js 示例整理后分发。
- **代码许可**：three.js 仓库本体为 MIT License；NASA 的卫星影像通常不受版权保护
  （NASA 官方说明：其影像一般可自由使用，但不得暗示 NASA 为衍生作品背书，
  并建议标注来源）。
- **本项目用法**：仅作为课堂教学演示的底图使用，不做商业再分发。
  如需对外商用或再发布，请自行复核 NASA 及各来源的最新授权条款。

## 更换贴图时的要求

1. 必须使用真实的卫星影像 / 夜间灯光影像 / 云层影像，**禁止手绘或伪造大陆轮廓**。
2. 昼面与夜面建议保持 2:1 的等距圆柱（equirectangular）投影，宽度 2048 或更高。
3. 替换后同步更新本文件的文件名、分辨率与来源说明。
