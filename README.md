# Limit-Free Nav · 限行日智停联程导航

一款专为城市尾号限行日打造的 **「限行边界智停决策大脑 + CarPlay 一键接力导航」** 移动端 Web 应用（PWA）。

专为解决主流地图（如高德 AI）在限行日去往限行区内目的地时“胡乱推荐高架桥停车、无法自动规划区外正规停车场与接驳”的痛点而生，首期深度适配**成都四环（绕城高速）限行场景**。

> ✅ **当前阶段**：V0.1 核心原型已搭建并编译通过（支持自定义车牌自动识尾号 · 打车优先 · 正规车场 + 灵活临停 + 地图自由点选）

---

## 快速启动与手机实测

```bash
# 确保使用 Node 20+（项目根目录已配 .nvmrc）
nvm use 20.19.0

# 安装依赖
npm install

# 启动本地与局域网服务（已内置高德 Web 服务安全代理）
npm run dev
```

启动后电脑访问 `http://localhost:5173`，手机连同一 Wi-Fi 打开终端输出的 `http://192.168.x.x:5173` 即可实测；在 iPhone Safari 中点击底部分享 → **添加到主屏幕**，即可像原生 App 一样全屏运行并一键唤起高德/苹果地图投屏 **CarPlay**。

---

## 核心理念

1. **绝不重造车载导航轮子**：自研“限行边界智停与 P+R 联程决策大脑”，算好 100% 合法、不穿区的正规停车场后，一键唤起高德地图 / 苹果地图自动接管 **Apple CarPlay** 投屏导航。
2. **防坑“三道锁”彻底消灭高架停车**：正规停车场 POI 硬过滤 + 限行多边形外扩 200m 安全缓冲区 + 驾车路径防穿区相交校验。
3. **两段式无缝接驳**：第一段车行至边界正规车场（记录车位） → 第二段一键切换地铁 / 步行 / 打车直达终点，办完事一键返程寻车。

---

## 规划文档索引

- [`docs/PROJECT_PLAN.md`](./docs/PROJECT_PLAN.md)：整体架构、核心算法（射线锚定 + 三道锁）、技术选型与 V0.1–V0.3 里程碑。
- [`docs/DEV_RULES_AND_PREP.md`](./docs/DEV_RULES_AND_PREP.md)：开发前准备清单（高德 Key、成都限行 GeoJSON、CarPlay URL Scheme）及个人作品集工程硬规范。
- [`docs/UI_PROTOTYPES.md`](./docs/UI_PROTOTYPES.md)：三套移动端页面交互原型方案对比与选型记录。

---

<p align="center">
  Crafted with ✨ by <strong>我一枪不开</strong> (<a href="https://github.com/l1hang">@l1hang</a>)
</p>
