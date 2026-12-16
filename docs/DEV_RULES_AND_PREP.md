# 开发前准备清单与作品集工程规范

## 一、 个人作品集硬规范（我一枪不开 · l1hang）

本项目归属于 `/Users/and1zzz/Desktop/作品集/`，后续初始化代码及迭代必须严格遵守以下规范：

1. **目录与命名**：
   - 项目路径：`/Users/and1zzz/Desktop/作品集/limit-free-nav`（简洁英文 `kebab-case`，无冗余前缀）。
2. **统一作者标识**：
   - `package.json`：设置 `"author": "我一枪不开 (l1hang)"`。
   - `index.html`：添加 `<meta name="author" content="我一枪不开 (l1hang)" />`。
   - `README.md` 底部统一署名：`Crafted with ✨ by **我一枪不开** ([@l1hang](https://github.com/l1hang))`。
   - **水印克制原则**：界面保持工具型产品的高级克制感，仅在设置/关于页低调展示作者署名，不遮挡地图视野。
3. **国内访问与部署友好**：
   - Vite 构建默认配置相对路径 `base: './'`，兼容腾讯云 EdgeOne Pages、阿里云 ESA Pages、Cloudflare Pages 与 GitHub Pages。
   - **严禁依赖海外 CDN**（严禁引入 Google Fonts、`unpkg`、`cdnjs`、`jsdelivr` 等），字体使用系统默认无衬线字体栈（`-apple-system, BlinkMacSystemFont, "PingFang SC", ...`），核心库与图标全部本地打包。
   - 项目初始化时配齐 `.gitignore`、`README.md` 与 `.github/workflows/deploy.yml` 自动部署模板。
4. **安全、隐私与知识产权规范**：
   - 高德 Web 服务 REST Key 与大模型 API Key 严禁硬编码在前端代码或提交至 Git 仓库，统一通过 `.env.local` 和 Serverless 环境变量注入。
   - 车牌尾号、常用地址、车位照片仅保存在用户设备本地（`localStorage` / `IndexedDB`），不上传第三方服务器。
   - **代码保密与发布节奏**：项目跑通前仅在本地（或 GitHub Private 私有仓库）开发，不提前公开源码；待跑通验证后，按需申请软著并采用合适的开源/非商用展示策略再上传至 GitHub 作品集。

---

## 二、 开发前外部资源准备清单

正式写代码前，需要准备以下 3 项免费资源（V0.1 原型阶段可先用 Mock 数据跑通交互，填 Key 即切换真实数据）：

### 1. 高德开放平台账号（个人实名认证）
登录 [高德开放平台](https://lbs.amap.com/) 创建应用 `limit-free-nav`，分别申请两个 Key：
- **Web 端（JS API）Key + 安全密钥 `jscode`**：用于前端地图渲染、限行红线多边形绘制、停车场气泡标注。
- **Web 服务（REST API）Key**：配置在后端边缘函数中，用于调用：
  - 周边搜索 POI（`types=150900` 停车场、`types=150500` 地铁站）
  - 驾车路径规划 2.0（支持 `avoidpolygons` 避让区域参数）
  - 公交/地铁路径规划 2.0 与步行路径规划

### 2. 静态地理与日历基础数据
- **成都限行区多边形 GeoJSON**：四环路（绕城高速 G4202）闭合多边形顶点坐标（GCJ-02 坐标系），内置为 `src/data/chengdu-limit-zone.json`。
- **年度法定节假日与调休配置**：内置 `src/data/holidays-2026.json`（标记法定放假与周末调休补班日，确保调休工作日正确触发限行判定）。

### 3. CarPlay 导航一键唤起协议（URL Scheme）参考
iPhone 连接 CarPlay 时，通过前端 `window.location.href` 唤起对应地图 App 即可自动投屏至车机：
- **高德地图（iOS）**：
  ```text
  iosamap://path?sourceApplication=limitfreenav&dlat={lat}&dlon={lon}&dname={name}&dev=0&t=0
  ```
  > 如需锁定防穿区途经点，可补充高德路径规划途经点参数或引导至已避让路线。
- **苹果原生地图（iOS）**：
  ```text
  maps://?daddr={lat},{lon}&dirflg=d
  ```
  > 中国大陆地区苹果地图底层数据同为 GCJ-02 坐标系，直接传入高德坐标即可零偏移导航。
- **百度地图（iOS 备选）**：
  ```text
  baidumap://map/direction?destination=name:{name}|latlng:{lat},{lon}&coord_type=gcj02&mode=driving&src=ios.limitfreenav
  ```

---

## 三、 待拍板决策项（进入代码开发前确认）

- [x] 选定页面交互原型风格（已锁定：**终极黄金混搭版**，见 [`UI_PROTOTYPES.md`](./UI_PROTOTYPES.md)）
- [ ] 确认首期默认接驳偏好权重（地铁优先 vs 打车优先 vs 综合耗时优先）
- [x] 准备高德开放平台 Key（已安全写入本地 `.env.local`，并由 `.gitignore` 严格隔离）
