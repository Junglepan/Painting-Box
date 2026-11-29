# 照片列表点击区域修复

## 目标与交互

- 修复 v0.2.0 将状态行移出预览按钮后，下半部点击无效的问题。v0.1.19 / v0.2.0 浏览器对照已复现：同一状态图标点击，前者选中照片，后者保持空选中。
- 卡片除复选框和操作区以外均可切换预览，保留再次点击当前照片取消预览的既有行为；原生预览按钮继续支持键盘。
- 操作区以浅背景、边框与预览区区分；整个操作区（包括按钮间隙）不切换预览。勾选、复制、导出、重试、移除行为独立。
- 200px 窄侧栏允许操作区换行，保持按钮尺寸与状态可读性。不调整解析、缓存或渲染管线，不新增依赖；原开发阶段仅交付功能分支，后续发布见下文。

## 实施与验证

1. `scripts/verify-photo-list-clicks.js`：使用 Playwright CLI 在 Vite 编辑器页注入 50 张测试照片；先验证下半部点击失败，再覆盖状态 SVG、留白、键盘、独立操作与连续切换。桥接与剪贴板使用测试替身，不写真实照片或系统剪贴板。
2. `src/components/photo-list/photo-list.tsx`：最小事件委托修复、操作区边界、窄侧栏布局。
3. `CHANGELOG.md`、`docs/neumorphism-apple-style-guide.md`：记录用户可感知变更及交互约定。检查 `docs/PLAN.md` / `AGENTS.md` 是否需要同步。
4. 浏览器检查 200/240/400px、明暗主题及失败行；运行 `bun test`、`bun run build`、`git diff --check`，独立代码审查。
5. 显式暂存本次文件，提交并推送 `feat/photo-preview-click-fix`，核对远端提交；保留本地图片与 output。

浏览器回归运行方式（先 `bun run dev`）：

```sh
playwright-cli -s=photo-click open 'http://localhost:1420/?app=1'
playwright-cli -s=photo-click run-code --filename scripts/verify-photo-list-clicks.js
```

可使用已安装的 Playwright CLI 或 `npx --package @playwright/cli playwright-cli`，不需要新增项目依赖。

## 验证记录（2026-11-29）

- RED：提交内的浏览器脚本在修复前首项报错 `lower status SVG selects the photo`，与 v0.1.19 / v0.2.0 对照结果一致。
- GREEN：Chrome 中 78 项交互断言通过；覆盖 50 张照片下半部逐一切换、20 次立即交替点击无漏点/双切换、键盘、Shift 勾选、操作组空隙和禁用按钮。清空测试浏览器存储后重跑亦通过。
- 200/240/400px 各自明暗主题共 6 种布局均无横向裁切，普通行和失败四按钮行保持 24px 操作按钮；截图已检查。最窄宽度下操作区自然换行。
- `bun test`：284 pass、0 fail、7538 assertions；`bun run build` 通过，仍有原有主包超过 500kB 的非阻断提示；`git diff --check` 通过。
- 独立代码审查无阻塞项，另重跑列表 SSR 测试 4 pass / 0 fail。`docs/PLAN.md` 的功能范围及 `AGENTS.md` 的约束未改变，无需修改。
- 浏览器回归替换 Tauri 桥接与剪贴板，验证点击路由和前端行为；未执行原生安装包导出或 Windows WebView 验证。本次未修改 Rust / Tauri 接口。
- 本地截图与日志保留于 `output/playwright/preview-click-regression/`，不提交。回归脚本对更新检查使用固定响应，避免外部 GitHub API 限流影响检查。

## v0.2.1 集成发布（2026-11-29）

- 用户试用后授权合并 `master` 并发布最新安装包，将本次修复纳入 `v0.2.1` 补丁版本。
- 同步前端、Tauri、Cargo 及锁文件版本；通过本地发布验证后合并并推送主干与版本标签。
- 沿用发布工作流生成 macOS Universal 与 Windows x64 安装包；核对两端构建、资产版本和校验和后，将草稿发布为最新正式版。
- v0.2.1 本地发布验证：284 项前端测试、64 项 Rust 测试（0 failed / 0 ignored）、生产构建、`cargo check --locked`、`cargo clippy --locked -- -D warnings` 全部通过。首次 Rust 冒烟测试缺少 `PHASE2_SAMPLE_PATH`，按 README 指向仓库默认样图后全量重跑通过；六个应用版本字段均已核对为 0.2.1。
