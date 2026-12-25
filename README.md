# SportFitFile

[sportfitfile.com](https://sportfitfile.com) — 浏览器端的运动文件工具站：转换、修复、编辑、查看 FIT / GPX / TCX / CSV / JSON 活动文件。

**所有文件都在访客浏览器里解析，不上传、不存储、不记录。** 站点是纯静态的，没有后端服务，也没有 API。

---

## 功能概览 

| 类别 | 工具                              | 路径                        |
| -- | ------------------------------- | ------------------------- |
| 转换 | FIT / GPX / TCX / CSV / JSON 互转 | `/convert/`               |
| 修复 | 修复损坏的 FIT 文件                    | `/tools/repair-fit/`      |
| 编辑 | 修改日期时间（时区修正）                    | `/tools/time-adjuster/`   |
| 编辑 | 修改运动类型 / 设备                     | `/tools/sport-changer/`   |
| 编辑 | 剥离字段（GPS、心率、功率）                 | `/tools/field-stripper/`  |
| 编辑 | 修剪活动首尾                          | `/tools/trim/`            |
| 编辑 | 合并多个 FIT 文件                     | `/tools/merge/`           |
| 分析 | 活动查看器（地图、图表、分圈）                 | `/tools/viewer/`          |
| 计算 | 配速计算器                           | `/tools/pace-calculator/` |
| 计算 | 坡度调整配速                          | `/tools/grade-pace/`      |

构建产物共 **70 个页面**：首页 1、工具索引 1、工具页 9（转换器落在 `/convert/`）、转换枢纽 1、转换组合页 8、配速页 47（索引 1 + 距离页 5 + 目标时间页 41）、about、privacy、404。

---

## 技术栈

| 层       | 选型                                   | 说明                                                            |
| ------- | ------------------------------------ | ------------------------------------------------------------- |
| 站点生成    | **Astro 7.5.3**                      | 静态预渲染，零前端框架、零运行时框架 JS                                         |
| 浏览器脚本   | **原生 JS（classic script + UMD）**      | 挂全局命名空间（`Fit` / `Formats` / `UI` / `Charts`），按固定顺序 `defer` 加载 |
| 构建期语言   | TypeScript（`astro/tsconfigs/strict`） | 只用于 `src/lib/`，不进浏览器                                          |
| 内容校验    | Zod（`astro/zod`）                     | 校验 `src/data/*.json`，字段写错在构建期报错                               |
| FIT 编解码 | **自研**（`src/scripts/fit.js`）         | 浏览器端读写 FIT；Garmin 官方 SDK 只作测试裁判，不随站点发布                        |
| 地图      | 腾讯地图 GL JS                           | 合规要求；无 key 时降级为 Canvas 自绘轨迹，工具仍可用                             |
| 部署      | **Cloudflare Workers Static Assets** | 产物即 `dist/`，无 Worker 脚本                                       |
| 运行环境    | Node ≥ 22                            | Workers Builds 镜像为 Ubuntu 24.04 + Node 24                     |

---

## 目录结构

```
.
├── astro.config.mjs          # site / directory 格式 / 资源指纹配置
├── wrangler.toml             # Workers Static Assets：directory=./dist、404-page
├── tsconfig.json
├── public/                   # 原样拷贝到 dist/
│   ├── _headers              # 安全头 + /_astro/* immutable 缓存
│   ├── favicon.svg
│   ├── favicon.ico           # 32×32，PNG-in-ICO
│   ├── apple-touch-icon.png
│   └── og-default.png        # 1200×630 社交预览图（og:image / twitter:image）
├── src/
│   ├── data/                 # 内容唯一来源（文案、SEO、FAQ、结构化数据）
│   │   ├── site.json         #   站点信息、导航、页脚
│   │   ├── home.json         #   首页
│   │   ├── tools.json        #   10 个工具（含脚本清单、FAQ、步骤）
│   │   ├── convert.json      #   格式定义 + 8 个转换组合
│   │   └── pace.json         #   5 个距离 × 目标时间 + 距离页文案（summary / notes）
│   ├── layouts/Base.astro    # 页面骨架：meta、OG、JSON-LD、脚本注入
│   ├── components/
│   │   ├── Header / Footer / Breadcrumb / Faq / Related / Steps / Dropzone
│   │   ├── ToolPage.astro    # 工具页外壳
│   │   └── workbench/        # 10 个工具的工作台 UI
│   ├── lib/
│   │   ├── schema.ts         # Zod 内容模型
│   │   ├── data.ts           # 加载并校验 JSON
│   │   ├── assets.ts         # 脚本名 → 带内容哈希的 URL（字面量 ?url 映射）
│   │   ├── seo.ts            # title/description/canonical/OG、FAQ、Breadcrumb、WebApplication JSON-LD
│   │   ├── pace.ts           # 配速 / 分段 / 坡度调整计算
│   │   └── sitemap.ts        # sitemap 与 robots 生成
│   ├── pages/
│   │   ├── index.astro  about.astro  privacy.astro  404.astro
│   │   ├── sitemap.xml.ts  robots.txt.ts
│   │   ├── tools/index.astro  tools/[slug].astro
│   │   ├── convert/index.astro  convert/[pair].astro
│   │   └── pace/index.astro  pace/[goal].astro  pace/[slug]/index.astro
│   ├── scripts/              # 浏览器脚本（全部原样保留，不打包、不改写）
│   │   ├── fit.js            #   FIT 编解码
│   │   ├── formats.js        #   GPX / TCX / CSV / JSON 解析与生成
│   │   ├── ui.js  charts.js  map.js
│   │   ├── config.js         #   运行时配置（地图 key，公开、勿放密钥）
│   │   ├── profile-data.js   #   Garmin profile 命名表（约 142 KB）
│   │   ├── tools/            #   10 个工具各自的逻辑
│   │   └── package.json      #   {"type":"commonjs"}，见下方「注意事项」
│   └── styles/main.css
├── scripts/gen-profile.mjs   # 从 Garmin 官方 profile 重新生成 profile-data.js
└── tests/
    ├── fit.test.mjs          # 26 项编解码测试（官方 SDK 做裁判）
    ├── browser.smoke.mjs     # Chromium 真机冒烟
    ├── compare.mjs           # 与旧 Rust 产物逐页对比（历史回归工具）
    ├── fixtures-*.fit        # 测试夹具
    └── vendor/sdk/           # Garmin FIT SDK 解码器，仅测试用
```

---

## 本地开发

```bash
npm install          # 或 npm ci（CI 环境）
npm run dev          # http://localhost:4321 ，热更新
npm run build        # 输出到 dist/
npm run preview      # 预览构建产物，默认 http://localhost:4321
```

需要 Node ≥ 22（当前本机 v22.23.4 / npm 10.9.9）。

### 测试

```bash
npm test                                          # 26 项 FIT 编解码测试
node tests/browser.smoke.mjs http://127.0.0.1:4321 # 需先 npm run preview
```

- `npm test` 依赖 `tests/vendor/sdk/`（已入库），不需要额外安装。
- 冒烟测试需要 `playwright-core`，仓库不 vendor：装到本地，或用环境变量 `PLAYWRIGHT_CORE` 指向已安装的副本。脚本里的 `CHROME` 常量是本机 Chromium 的绝对路径，换机器要改。
- `node tests/compare.mjs <旧 Rust 产物目录>` 用于和迁移前的产物逐页比对（title / description / canonical / OG / h1 / 脚本集合与顺序 / JSON-LD / 内链 / sitemap / robots / `_headers`）。旧基准可用 `git worktree add /tmp/rust-wt main` 重新生成。

### 重新生成 profile 命名表

```bash
node scripts/gen-profile.mjs [profile.js 的路径或 URL]
```

只在升级 Garmin profile 时需要；产物 `src/scripts/profile-data.js` 已入库。

---

## 部署

**推荐：Git + Cloudflare Workers Builds（自动部署）**

1. 推送代码到 GitHub 仓库（生产分支 `main`）。
2. Cloudflare 控制台 → **Workers & Pages** → **Create** → **Workers** → **Import a repository**，选择该仓库。
3. 构建配置：
   | 项                      | 值               |
   | ---------------------- | --------------- |
   | Production branch      | `main`          |
   | Build command          | `npm run build` |
   | Build output directory | `dist`          |
4. 保存后每次 push 自动构建发布。Git 集成会自动生成 API token，无需 `wrangler login`。

`wrangler.toml` 已配好，无需改动：

```toml
name = "sportfitfile"
compatibility_date = "2026-12-24"

[assets]
directory = "./dist"
not_found_handling = "404-page"   # 必须显式写，Workers 不会从 404.html 推断
```

> Workers Builds **不读** `wrangler.toml` 里的构建命令，构建命令要在控制台 Settings → Build 里设。

**手动部署（临时/验证用）**

```bash
npm run build
npx wrangler deploy
```

**部署后验证**（`_headers` 语法错误会静默失败，务必检查）

```bash
curl -sI https://sportfitfile.com/ | grep -i 'content-security\|x-content-type'
curl -sI https://sportfitfile.com/_astro/<带哈希的文件>.js | grep -i cache-control
```

预期：HTML 只有安全头（缓存交给 Workers 默认 `public, max-age=0, must-revalidate`），`/_astro/*` 为 `public, max-age=31536000, immutable`。

---

## 注意事项（改动前先看）

**资源与脚本**

- 脚本用 `?url` 字面量导入以获得内容哈希，映射写在 `src/lib/assets.ts`。**新增脚本要同时改三处**：`src/lib/assets.ts`（加映射）、`src/data/tools.json`（加脚本名）、脚本文件本身。`tools.json` 里写了映射表没有的脚本名会在构建期报错。
- `assetsInlineLimit: 0`（`astro.config.mjs`）：Vite 默认会把小于 4 KB 的资源内联成 data URI，`config.js` 只有 16 行会中招，内联后既无长缓存也偏离「原样保留」的要求。不要删掉这行。
- `src/scripts/package.json` = `{"type":"commonjs"}`：根 `package.json` 声明了 `"type": "module"`，没有这个文件 Node 会把 UMD 脚本当 ESM 解析，`require()` 拿到空对象，测试全挂。
- 这些脚本靠全局命名空间通信、依赖加载顺序，**不要改成 ES module，也不要让打包器重排**。

**路由**

- 配速目标页是单段 `/pace/{race}-in-{time}/`（如 `/pace/marathon-in-3h30/`），由 `src/pages/pace/[goal].astro` 与 `src/pages/pace/[slug]/index.astro` 两个同级单段路由提供，参数值不相交所以不冲突。不要改成嵌套路径。
- `build.format: 'directory'` 必须保留：canonical、内链、sitemap 全部带尾斜杠，与 Cloudflare 的目录 308 行为一致。

**显示与本地化**

- 时间必须按**录制地时区**显示：FIT 时间戳是 UTC，`activity` 消息的 `local_timestamp`(5) − `timestamp`(253) 才是设备时区偏移（`Fit.timeZoneOffset()`）。文件没写偏移时回落 UTC 并明确标注。
- 全站格式化固定 `en-GB`，不要用 `undefined`（浏览器语言），否则英文站会渲染出中文日期。

**地图**

- key 填在 `src/scripts/config.js` 的 `window.SPORTFITFILE_MAP_KEY`（在 `lbs.qq.com` 申请并按域名限制）。留空则降级为 Canvas 自绘轨迹。**该文件对所有访客可见，不要放任何密钥。**
- 开了 Cloudflare Web Analytics 或 JS 挑战后，需在 `public/_headers` 的 CSP `script-src` 里加 `https://static.cloudflareinsights.com`，否则脚本被拦。

**SEO 与内容**

- 社交预览图统一用 `public/og-default.png`（1200×630）。`Base.astro` 默认引用它；单页要换图时在 `PageMeta` 里给 `ogImage` / `ogImageAlt`，不要再改布局。
- `noindex` 的页面（如 404）**不输出 canonical**——`Base.astro` 里 canonical 与 robots 在同一个条件分支。
- `sitemap.xml` **不写 `lastmod`**：内容模型没有逐页修改日期，用构建日期给全部 URL 打同一个时间戳会让 Google 判定 lastmod 不可信。要加就先给数据加真实的 `updated` 字段。
- 配速长尾页的 FAQ 模板（`pace.json` 的 `faq`）每一条都必须带至少一个占位符（`{time}` / `{pace}` / `{distanceKm}` / `{speed}`）。没有占位符的通用问题会在 41 个页面上完全重复，是程序化 SEO 最典型的降权信号。新增模板时用 `node` 跑一遍跨页去重检查。
- `pace.json` 的 `races[].summary` / `notes` 是 `/pace/{race}/` 距离页的正文来源，改文案只改这里，不要写进 `.astro`。

**缓存头**

- `public/_headers` 只有两条规则：`/*` 只放安全头，`/_astro/*` 放 immutable。**不要在 `/*` 里也写 `Cache-Control`** —— 同一响应头被两条规则命中时 Cloudflare 会用逗号合并，值会坏掉。

---

## 许可与第三方

- FIT 协议命名表取自 Garmin FIT SDK，遵循 FIT Protocol License；官方解码器仅用于测试，不随站点发布。
- 地图使用腾讯位置服务。
