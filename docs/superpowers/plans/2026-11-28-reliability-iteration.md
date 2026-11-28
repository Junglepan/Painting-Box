# 导出与预览可靠性迭代

**目标**：保持现有模板效果和操作入口，修复审查发现的导出数据未就绪、同名覆盖、异常任务不结束及预览失败不可见问题。

**约束**：不引入新的重依赖；same-file 已在锁文件内，仅声明为直接依赖；保留用户工作区图片；不发布、不改版本号；保留无 EXIF 照片的导出能力。

## 实施与验收

- [x] `src/lib/templates.test.ts`、`src/lib/watermark/svg/templates.test.ts`：定位现有 3 个失败，补第 13 款模板、裁切可见区域/位置/缩放契约；不得通过删除边界断言恢复测试。
- [x] `src/lib/export/paths.ts` 和测试：同批同名照片分配独立输出；重命名避开历史路径；保留 skip/overwrite 的原有含义。先复现碰撞，再验证所有目标路径唯一。
- [x] `src/components/photo-list/photo-list.tsx`、`src/lib/export/` 执行器及测试：在生成 SVG 前补齐尺寸与 EXIF，保持点击时配置快照；准备、监听、调用任一步失败均结束任务；返回结果兜底丢失事件；快速重复点击只入队一次。
- [x] `src-tauri/src/render/io.rs`、`svg_export.rs`、`commands/photos.rs`：拒绝源目标同文件，传播最终写盘与后台任务错误，增加文件保护回归测试。
- [x] `src/components/preview/preview-pane.tsx`：失败分支优先于加载占位，加载文案中文化，使用可验证的状态判定。
- [x] `CHANGELOG.md`：记录可观察变更。核对 `docs/PLAN.md`、视觉指南和 `AGENTS.md` 是否受影响。
- [x] 验证：`bun test`、`bun run build`、`cargo test`、`cargo check`、`cargo clippy -- -D warnings`，审查完整 diff。

## 后续审查事项

方向、裁切、解析队列与静态资源条目已在后续 [图像质量迭代](2026-11-28-image-quality-iteration.md) 中处理，以下保留当轮审查清单以供追溯。

- JPEG EXIF Orientation 的预览与导出统一校正。
- 子路径部署下样图和 Logo 地址；展示页重复读取样图。
- 真实 24MP/50 张批量内存、耗时与桌面交互验证。
- 构建现有 Inter woff2 资源缺失告警。
- cinema-scope 在 original/1:1 裁切下底部水印可能覆盖照片。
- 重复导入产生幽灵解析 ID；已在队列的选中照片无法前置。
- 原子写入与磁盘已有文件的冲突策略（目前重命名依据本次会话记录）。

本轮自动化验证不代表整体产品已无问题，也不覆盖 Windows 原生运行和真实桌面交互。

## 本轮证据

- `bun test`：137 通过、0 失败（15 文件，789 断言）。
- `bun run build`：通过；存在既有 `/fonts/inter-regular.woff2` 和 `/fonts/inter-bold.woff2` 缺失告警。
- 完整 Rust 测试需设置 `PHASE2_SAMPLE_PATH` 为仓库内 `public/images/preview-default.jpg`；首次未设置时 2 个 smoke 用例失败，补上样图后全部执行：23 项单元测试、2 项冒烟、1 项覆盖 13 款模板的视觉基线测试通过，0 忽略。
- `cargo check`、`cargo clippy -- -D warnings` 均通过。
- Playwright 实际浏览器 + Tauri mock：验证预览错误提示、两张同名照片唯一输出、请求包含全部受保护输入路径、忙碌禁用/旋转反馈、防重复请求、失败原因可见与任务终态。原生文件对话框及真实系统 IPC 未由此测试覆盖。
- 跨照片保护补充：保存对话框和批量导出请求携带已导入源集合，Rust 按文件身份拒绝覆盖；单张/批次指向另一原图及硬链接的真实文件测试先失败后通过。
- `docs/PLAN.md` 追加当前可靠性迭代约束；视觉体系和协作约定未变，无需修改视觉指南与 `AGENTS.md`。
