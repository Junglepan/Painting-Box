# 水印字体与排版优化

## 目标与边界

上一轮已以 `016a019` 推送。本轮修复实际审计发现的字体不一致、大 Logo 越界、长中文溢出及窄画幅双栏碰撞，保留现有 13 款模板和同步 SVG 导出接口。不引入运行时字体解析依赖，不更改 Rust 渲染流程。

验收：切换字体确实改变预览字形；字体、图片未就绪时保留上一帧；多张 SVG 的滤镜和裁切 ID 相互隔离；合法最大字号/Logo 不压照片或越界；长文案在指定栏宽内可读，必要时先缩小再省略；普通短文案保留原字号。

## 实施与文件分工

1. **预览字体**：`src/components/preview/inline-svg-preview.tsx`、相关纯函数/测试、`preview-pane.tsx`、`src/components/showcase/template-showcase.tsx`、`src/lib/watermark/svg/shared.ts`。用双帧 inline SVG 共享已有本地字体，候选帧显式等字体和图片，完成后替换旧帧；取消过期任务，隔离资源 ID。避免每帧复制约 5.66 MiB 的中文字体 base64。
2. **确定性文字宽度**：`scripts/bake-font-metrics.ts`、`src/shared/font-metrics.json`、`src/lib/watermark/svg/text-layout.ts` 及测试；接入 Fuji、Leica、Film Strip、Hasselblad 的独立 SVG builder。从已有 TTF 离线提取 advance 表，浏览器/Bun 同步使用同一算法。度量不是完整 shaping；超限文本通过缩小/省略并设置 SVG textLength 保证边界。
3. **通用模板几何**：`src/lib/watermark/svg/simple-templates.ts` 及专门测试。为经典底栏/杂志大 Logo 预留高度，使用共享度量修正经典首行整体居中和限宽；处理裁切标记/杂志等双栏间距；极简角标无 Logo 时显示可见的回退文字。
4. **整合**：字体选项名称明确现有 Arial/PingFang 兼容映射，更新 `CHANGELOG.md`，按实际渲染确认需更新的视觉基线。各分工不覆盖他人修改。

实测补充：usvg 缺字回退会替换整段英文与中文；只有分段指定字体仍不够。混排现在为每段指定绝对 x、实际字重和独立 textLength，普通单字体文本保持原路径。NFC 规范化避免可组合重音被拆成零宽片段。Rust 仅新增回归测试，无生产逻辑改动。

## 验证

- 先添加可复现行为的失败测试，再实现；度量测试含中文、宽拉丁字母、混排、空字符串、最小字号、省略和 900/高分辨率等比例。
- 运行相关 Bun 测试、`bun test`、`bun run build`。
- 复跑 `output/typography-audit/generate.ts` 及 13 模板 × 9 配置的真实浏览器边界审计，检查默认图、大 Logo、中文长文案、窄照片和未知品牌。
- 浏览器实测字体切换、快速连续参数更新、13 张卡片资源隔离与加载失败保留上一帧；用 Rust 代表性导出对照字体和 textLength 行为。
- 刷新确实改变的 SVG fixtures，先检查图片再更新哈希；运行 `PHASE2_SAMPLE_PATH=…/public/images/preview-default.jpg cargo test`、`cargo check`、`cargo clippy --all-targets -- -D warnings`。
- 保留本地桌面应用运行，报告实际通过项与未覆盖的平台/输入；不将本地审计产物或用户图片提交。

## 验证结果（2026-11-28）

- `bun test`：240 通过、0 失败，7415 assertions；`bun run build` 通过。新增字体表无运行时依赖，但主 JS 包为 615.44 kB（gzip 191.54 kB），Vite 给出超过 500 kB 的体积提示，未通过调高阈值隐藏。
- `cargo test`：64 通过、0 失败、0 ignored；`cargo check` 与 `cargo clippy --all-targets -- -D warnings` 通过。使用计划中的样图环境变量运行完整导出 smoke tests。
- 13 模板 × 17 配置共 221 组真实 Chrome SVG 检查：无文字越画布、文字框互相重叠、Logo 越界或压住照片。含横竖图、最大 Logo/字号、中文多行、宽 W、四字体中英文混排及未知品牌；代表图已人工查看。
- 48 个真实前端 helper 生成的混排用例与独立字体参考逐像素相同，24 个限宽/对齐用例通过；Rust 真实常规/粗体中文确有不同字形。字体 fixture 现由 `bun run bake-svg-fixtures` 一并生成，Bun 校验其与当前 helper 一致。
- 实际预览组件在 Chrome 中验证字体选择、字体/图片延迟及失败保留旧帧、60 次连续更新无空白且最多两帧、13 卡裁切 ID 唯一。禁用 Bebas 伪粗后，与真实字重的像素差异为 0。
- 默认 Rust 视觉基线中 11/13 哈希不变；人工检查后更新极简角标（关闭字段不再泄露参数）和富士胶囊（按字宽定位）两项预期基线。
- `git diff --check` 通过。证据留在 `output/typography-audit/` 与 `output/playwright/font-design-probe/`，不入库。

## 验证边界

- 本地 Tauri 开发进程与 Vite 已保留运行。自动视觉验收使用 Chrome；真实 WKWebView 与 Windows 最终观感尚未自动实测。
- 本轮双帧保障针对已生成 SVG 的候选资源加载；原有切换尚未生成缩略图的照片时显示 skeleton、Logo 请求完成前沿用旧资产的行为未扩展。
- 度量使用内置字体 advance，并用分段宽度保障排版；不等同完整 OpenType shaping。NFC 可组合重音已覆盖，其他复杂字素/缺失字形仍需专门验证。
