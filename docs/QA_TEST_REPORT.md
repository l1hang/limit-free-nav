# 🧪 Limit-Free Nav（限行智停）质量测试与回归档案

> 本档案记录 `limit-free-nav` 每次发版前的自动化回归测试、边界验证、隐私扫描及线上缺陷复盘。
> 全局作品集测试门禁见 `/Users/and1zzz/Desktop/作品集/作品集质量与测试总档案.md`。

---

## 一、 自动化测试执行方式

```bash
# 1. 本地直连高德 Web 服务验证算法与 6 组多方向避限算路
npm run test:qa

# 2. 直连线上 EdgeOne Pages 代理（https://nav.l1hang.top/api/amap）回归验证
npm run test:qa:prod

# 3. TypeScript 类型检查 + 生产包构建验证
npm run build
```

---

## 二、 发版测试记录

### `v0.1.2`（2026-12-17）— iOS PWA 刘海屏 / 灵动岛与全机型安全区适配

- **触发原因**：真机实测（BUG-002）发现 iPhone 通过 Safari 添加到主屏幕独立全屏打开时，顶部车牌号限行胶囊被刘海屏/灵动岛遮挡。
- **修复内容**：
  1. `src/index.css` 新增 `100dvh` 动态视口高度与全套 `env(safe-area-inset-top / bottom / left / right)` 安全区样式类。
  2. 顶部限行灵动胶囊、右侧悬浮按钮组、自由选点提示条全部自动叠加顶部安全区偏移，彻底避开刘海屏/灵动岛。
  3. 底部主抽屉、两步执行屏、车辆设置弹窗叠加底部安全区与 `dvh` 最大高度滚动保护，彻底避开 iPhone 底部小黑条（Home Indicator）与小屏遮挡。
  4. 切换日/夜模式时同步更新 `<meta name="theme-color">`。
  5. `scripts/verify-routes.mjs` 新增移动端安全区适配静态断言（19/19 通过）。

---

### `v0.1.1`（2026-12-17）— 限行路线 0 穿区稳定性与硬拦截专项修复

- **触发原因**：线上外出实测（BUG-001）发现开启「模拟限行」后，应用内规划出的推荐路线直接穿过成都四环限行区。
- **修复内容**：
  1. **串行节流 + 指数退避重试**：`fetchAmapApi` 增加 260ms 全局串行请求队列与最多 3 次自动重试，消除高德 3 QPS 限流与 EdgeOne 代理并发掉包（修复前并发失败率高达 50%）。
  2. **彻底禁止静默直线兜底**：`planDrivingSegment` 在避限算路失败时严禁降级返回 `[起点, 终点]` 两点直线；若单次 `avoidpolygons` 仍穿区，自动计算四环外侧绕城中继途经点（`computeRingBypassWaypoints`）强制重算。
  3. **穿区硬拦截**：`auditSpotSafety` 将「无有效轨迹」或「起点在区外但路线穿区」直接判为 `danger` 拦截，绝不展示穿区推荐方案。
  4. **四环外对角线避限 + CarPlay 途经点注入**：目的地在四环外且处于限行/模拟限行态时，新增 `planDirectAvoidLimitRoute` 在地图上绘制 0 穿区绕城路线；唤起高德导航时自动注入 1~2 个四环外安全途经点。

#### 自动化回归测试结果

| 测试维度 | 执行环境 | 结果 | 关键数据 |
| :--- | :--- | :--- | :--- |
| 地理围栏边界校验（4 个四环内 + 4 个四环外） | `npm run test:qa` | ✅ 8/8 通过 | 太古里/金融城/天府广场/宽窄巷子 vs 犀浦/华阳/温江/龙泉大面 |
| 穿区直线 & 空轨迹拦截校验 | `npm run test:qa` | ✅ 2/2 通过 | 两点穿城直线、空轨迹均判定为不安全 |
| 工程规范与部署避坑静态检查 | `npm run test:qa` | ✅ 2/2 通过 | 无精确小版本 `.nvmrc`，作者署名规范 |
| 真实 6 方向高德避限算路（本地直连） | `npm run test:qa` | ✅ 6/6 通过 | 南→北、西南→东北、西→东、西→南、东→西北、北→南对角线全部 **0 穿区** |
| 真实 6 方向高德避限算路（线上 EdgeOne 代理） | `npm run test:qa:prod` | ✅ 6/6 通过 | `https://nav.l1hang.top/api/amap` **18/18 通过，0 丢包，0 穿区** |
| 生产构建与 TypeScript 检查 | `npm run build` | ✅ 通过 | `tsc -b && vite build` 零报错（1.79s） |
| 隐私与密钥全仓扫描 | `git grep` | ✅ 通过 | `PRIVACY_CLEAN`，无真实车牌与明文 API Key |

---

Crafted with ✨ by **我一枪不开** ([@l1hang](https://github.com/l1hang))
