# Photo List Batch Actions Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development. Work only in assigned files; preserve others' edits and local output artifacts.

**Goal:** 新建功能分支，实现照片状态筛选、多选移除/解析/导出和相关交互优化。

**Architecture:** 保留 selectedId 单张预览语义，photo store 增加独立 checkedIds 与批量原子动作。纯列表模型索引状态、计数与范围选择；导出 controller 从现有 PhotoList 中抽出，接收显式目标快照并沿用现有 runner。UI 只组合模型、store 和导出 controller。

**Tech Stack:** React 19、TypeScript strict、Zustand、Tailwind、Bun test、现有 Tauri 2 API。

## Task 1 · 状态模型与批量 store（worker）

Files: `src/stores/photo-store.ts`, `src/stores/photo-store.test.ts`, `src/components/photo-list/photo-list-model.ts`, `src/components/photo-list/photo-list-model.test.ts`。

- [x] RED：测试两维状态/计数、最新与 active 导出优先级、空 EXIF 正常、可见选择/范围选择；测试 checkedIds 去重/未知 ID、批量移除原子清理、重试仅失败阶段与不重入 loading。
- [x] GREEN：实现 `checkedIds`, `setChecked(ids)`, `toggleChecked(id)`, `removePhotos(ids)`, `parsePhotos(ids)`；保留旧 API，清空/单张移除也清理勾选。模型导出滤镜常量、一次索引、筛选与选择工具。
- [x] Run `bun test src/stores/photo-store.test.ts src/components/photo-list/photo-list-model.test.ts`，记录真实 RED/GREEN。

## Task 2 · 子集导出与安全快照（worker）

Files: `src/components/photo-list/use-photo-export.ts`, associated test/helper files, `src/lib/export/paths.ts`, `src/lib/export/paths.test.ts`。不编辑 PhotoList；由 root 接线。

- [x] RED：子集 planner 保留全部原图保护；目标快照去重、移除后过滤、空集合不回退；等待路径时参数与目标不漂移。
- [x] GREEN：抽出已有导出状态/队列逻辑，公开单张、批量目标导出、格式/质量/冲突、目录选择、错误与 busy IDs。保持单张合并、并发计数与导出源文件保护。目录选择期间保存配置和目标快照；取消/失败释放锁。
- [x] Run path/runner/prepare/新 helper tests；不得更改 Rust 接口。

## Task 3 · 列表交互（root）

Files: `src/components/photo-list/photo-list.tsx`, optional `photo-list-controls.tsx`, `photo-list.test.ts`。

- [x] RED：SSR 契约测试状态控件、勾选可访问性、忙碌保护与失败重试先失败；接线后通过，并以浏览器受控桥接验证批量范围与异步交互。
- [x] GREEN：接入筛选/计数、复选框、可见全选反选与 Shift 连选、隐藏选择提示、批量操作；保留每行单张预览、复制、导出。缩窄行内操作布局，Windows 路径正确显示文件名。
- [x] 导出范围明确、数量与提交源一致；只在列表主体处理快捷键，保护输入与弹层。
- [x] 空态、错误和解析重试清楚，主题颜色与可访问名称完整。

## Task 4 · 文档与验收（root + reviewer）

Files: `CHANGELOG.md`, `README.md`, `src/components/layout/help-dialog.tsx`, `docs/PLAN.md`, `docs/neumorphism-apple-style-guide.md`。

- [x] 追加 Unreleased 和使用说明；同步当前功能方案及选择/筛选样式约定。AGENTS 无新约束则不改。
- [x] `bun test`、`bun run build`、`git diff --check`；浏览器验证过滤、选择、移除、导出快照、取消/失败收尾和200/240/400px明暗布局。
- [x] 独立规格/代码审查，修复发现后按影响重验。
- [x] 逐条对照设计验收证据，报告分支与测试结果；开发验收阶段保留功能分支，保留用户图片和 output。

## 验证记录（2026-11-28）

- 分支由 v0.1.19 / `3879118` 创建；开发验收时保留在功能分支，随后集成到 `master`，纳入 v0.2.0。
- 状态/store focused：36 pass；导出 focused：37 pass；新增 UI SSR 首次 4 fail，接线后 4 pass。
- 全量 `bun test`：284 pass、0 fail、7538 assertions；`bun run build` 通过。保留原有 Vite 主包超过 500kB 的非阻断提示和 Bun 中 Zustand 的无 localStorage 提示。
- 真实 Chrome 页面累计 56 项检查：两维筛选、空态、隐藏选择、可见/范围选择、Meta/Control 快捷键、批量移除/解析重试、三种导出范围、重复提交、单张合并、目录取消/异常、延迟目录期间的目标/格式快照，以及任务成功/失败后的解除保护。
- 200px 侧栏弹层裁切先实测复现（240px 弹层超出侧栏），修复后为 184px；200/240/400px 各自明暗两种布局内全部操作控件无横向溢出。已检查截图。
- 独立审查发现的弹层裁切、SSR 跨测试状态泄漏均修复；原失败组合重跑 77 pass。文档与实现复审无新阻塞。
- 浏览器导出通过受控 Tauri bridge 验证实际调用参数、异步时序与错误反馈；本轮未重新执行 macOS/Windows 原生安装包端到端导出，Rust/Tauri 接口未改。
- 详细日志/截图保留于本地 `output/playwright/photo-batch/`，不提交。AGENTS.md 无需新增约束；用户图片与其他 output 内容保持原样。
