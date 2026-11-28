# 图像方向、裁切与加载质量迭代

**目标**：沿用现有功能与设计，使原照片方向、裁切水印位置、解析队列和静态资源加载符合用户预期。

## 实施计划

- [x] `src-tauri/src/images/mod.rs`、`render/svg_export.rs`：统一 EXIF Orientation，保留普通 JPEG 快路径，新增 2–8 镜像旋转/尺寸/导出验证；不重复旋转系统解码的 HEIC。
- [x] `src/stores/photo-store.ts` 及测试：同批/跨批导入去重；队列只包含真实照片；选中照片的前置请求必须生效；使用 Set 降低重复扫描。
- [x] `src/lib/watermark/svg/simple-templates.ts` 及测试：cinema-scope 在非默认裁切比例下为可见水印留出真实底栏；默认模板视觉保持不变，无水印不强制留栏。
- [x] 静态资源：`src/index.css` 移除不存在的 woff2 回退；`src/lib/tauri/logo.ts`、预览与展示页使用部署 base 路径；共享样图加载避免 13 张展示卡重复读取转换，失败后可重试。
- [x] 验证：新增行为先 RED 后 GREEN；`bun test`、`bun run build`；Rust 完整测试、check、clippy。使用子路径构建检查资源实际可访问，必要时浏览器验证。
- [x] 同步 CHANGELOG 与验证记录；保留全部上一轮改动与用户未跟踪图片。

不引入新依赖，不发布、不修改版本号。真实 Windows/HEIC 和 24MP 大批量性能仍需单独验证。

## 验证结果与修正

- 前端全量 154 项通过。生产构建通过，Inter 资源告警消失；默认 cinema-scope SVG 与现有 fixture 逐字一致。
- Rust 全量 24 项单元、5 项方向集成、2 项冒烟、1 项覆盖全部 13 模板的视觉基线通过，0 忽略；`cargo check` 和 `cargo clippy -- -D warnings` 通过。冒烟使用 `PHASE2_SAMPLE_PATH` 指向仓库内默认样图。
- HEIC 实测修正了最初假设：sips 转换后可能保留尚未应用的 EXIF 方向，因此仅读取并应用转换后 PNG 的方向，不再次应用原 HEIC 方向。合成 HEIC 的 1–8 均通过；原生 iPhone irot/imir 容器样本未验证。
- 子路径生产构建：`VITE_BASE_PATH=/Painting-Box/ bun run build`。Playwright 浏览器确认 13 张展示图全部加载、默认样图只有 1 次请求；编辑器的 Logo 与 Inter 常规/粗体资源均从该子路径加载，主预览可见。
- 补充手动保存并发路径保护：浏览器 mock 先复现两任务写同一文件，修复后仅第一项入队，第二项显示原因；第一项完成后允许再次导出到该路径。
- 浏览器仍观察到 GitHub latest API 的 403，应用使用现有回退逻辑；这不是本地资源加载失败。Bun 中 photo-store 测试产生无 localStorage 的 Zustand 提示，未隐藏警告。

后续重点：真实 24MP/50 张性能与内存、原子写盘和跨会话磁盘冲突、原生桌面与 Windows 验证。
