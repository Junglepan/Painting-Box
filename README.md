<p align="center">
  <img src="src-tauri/icons/icon.png" alt="Painting Box 图标" width="96">
</p>

<h1 align="center">Painting Box</h1>

<p align="center">
  <strong>为照片加上画框、拍摄参数和你的署名。</strong><br>
  面向摄影爱好者的桌面水印工具，在本地完成 EXIF 读取、画框排版与批量导出。
</p>

<p align="center">
  <a href="https://github.com/Junglepan/Painting-Box/releases/latest"><img src="https://img.shields.io/github/v/release/Junglepan/Painting-Box?style=flat-square" alt="最新发行版本"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-64748b?style=flat-square" alt="支持 macOS 与 Windows">
  <a href="https://github.com/Junglepan/Painting-Box/releases"><img src="https://img.shields.io/github/downloads/Junglepan/Painting-Box/total?style=flat-square" alt="发行包下载量"></a>
</p>

<p align="center">
  <a href="https://github.com/Junglepan/Painting-Box/releases/latest"><strong>下载桌面版</strong></a>
  · <a href="#快速上手">快速上手</a>
  · <a href="#模板一览">浏览模板</a>
  · <a href="#本地开发">本地开发</a>
</p>

![Painting Box 桌面工作台：左侧参数、中间照片预览、右侧照片列表与底部模板库](docs/preview.png)

<p align="center"><sub>「2.35:1黑边」实拍预览。选好风格，调整留白，再把整组照片导出。</sub></p>

## 可以做什么

- **从 13 款模板开始**：经典底栏、电影黑边、胶片齿孔、品牌风格与相纸装裱，覆盖不同的照片分享场景。
- **让拍摄信息随照片呈现**：读取机身、镜头和拍摄参数，按模板选择显示项；支持拍摄日期与自定义文字。
- **调出自己的画框**：分别设置裁切比例与画布比例，调整主图占比、背景、圆角、边框、阴影和文字样式。
- **选择合适的品牌 Logo**：根据 EXIF 自动匹配，也可手动选择；提供黑白版本的 Logo 支持跟随背景切换。
- **整理照片列表**：按解析/导出状态筛选，独立勾选或 Shift 连选，再批量解析、重试、移除或导出；移除保留原文件。
- **统一处理一组照片**：保存个人预设，复用当前样式，批量导出 JPG、PNG 或 WebP，并选择同名文件的处理方式。
- **边调边看**：预览与导出共用 SVG 排版；界面支持亮色、暗色与跟随系统。

> 本文介绍当前源码中的功能。安装包的功能与修复进度，请以对应 [Release](https://github.com/Junglepan/Painting-Box/releases) 和 [更新日志](CHANGELOG.md) 为准。

## 下载与安装

前往 **[最新发行版](https://github.com/Junglepan/Painting-Box/releases/latest)**，在 **Assets** 中选择安装包：

| 平台 | 选择的文件 | 安装方式 |
| --- | --- | --- |
| macOS · Apple Silicon / Intel | 名称含 `universal` 的 `.dmg` | 打开后将 Painting Box 拖入「应用程序」 |
| Windows · x64 | 名称以 `_x64-setup.exe` 结尾的安装程序 | 运行安装程序，按提示完成安装 |

需要桌面应用时，请下载上述安装包；GitHub 自动附带的 **Source code** 是源码压缩包。

<details>
<summary>macOS 首次打开提示「无法验证开发者」或「已损坏」</summary>

确认安装包来自本仓库的 Releases，并已放入「应用程序」。如果系统拦截首次启动，可在终端中移除这个应用的隔离标记后重试：

```bash
xattr -dr com.apple.quarantine "/Applications/Painting Box.app"
```

如果仍无法打开，请重新下载安装包，并在 [Issues](https://github.com/Junglepan/Painting-Box/issues) 中提供 macOS 版本、应用版本与完整提示。

</details>

## 快速上手

1. **导入照片**：将照片拖入窗口，或点击右侧照片列表的「＋」。
2. **选择模板**：从底部模板库选择风格，在中间预览区查看效果。
3. **调整画面**：在左侧参数面板设置裁切、画布、显示项与文字；各模板提供的参数略有不同。
4. **保存常用样式**：在底部预设区保存当前配置，下次直接复用。
5. **筛选与多选**：在照片列表按状态筛选；勾选框独立于预览，支持 Shift 连选、全选/反选当前结果。切换筛选后仍保留勾选，隐藏数量会显示。
6. **导出照片**：单张使用卡片导出按钮，批量可选择已选照片、当前筛选或全部照片，确认数量后开始。

在照片列表内，Cmd/Ctrl+A 全选当前结果，Escape 清除勾选，Delete/Backspace 从列表移除已选照片（保留磁盘文件）。正在准备或导出的照片暂不能移除；解析失败可重试。

设置默认导出目录后，可直接保存到该目录。批量导出遇到同名文件时，可选择 **跳过、覆盖或自动重命名**。

### 格式支持

| 操作 | 格式 | 说明 |
| --- | --- | --- |
| 导入 | JPG / JPEG、PNG | macOS 与 Windows |
| 导入 | HEIC | 当前仅 macOS 支持解码 |
| 导出 | JPG、PNG、WebP | JPG 可设置质量，WebP 当前使用无损编码 |

RAW、TIFF 和 WebP 暂未开放导入。机身与拍摄参数取决于照片中保留的 EXIF；缺少 EXIF 的照片仍可使用画框，没有可用 EXIF 时水印信息区会隐藏。

## 模板一览

| 风格 | 模板 | 画面特点 |
| --- | --- | --- |
| 日常画框 | **经典底栏** | Logo 与文字组合居中，适合通用照片分享 |
| 日常画框 | **杂志双栏** | 品牌信息与拍摄参数左右分列 |
| 日常画框 | **极简角标** | 图片下方的右对齐 Logo，保留更多留白 |
| 电影与胶片 | **电影黑边** | 上下黑边，底部展示拍摄信息 |
| 电影与胶片 | **2.35:1黑边** | 默认宽银幕裁切搭配 16:9 画布 |
| 电影与胶片 | **胶片齿孔** | 两侧齿孔与黑色边框，呈现胶卷风格 |
| 品牌风格 | **徕卡风** | 双栏文字、红色分隔线与底部细线 |
| 品牌风格 | **富士经典** | 米白底、绿色字标与胶片模拟标签 |
| 品牌风格 | **哈苏** | 黑底橙色字标，搭配机型和拍摄参数 |
| 冲印与装裱 | **旧相册** | 米色底纹与四角照片夹 |
| 冲印与装裱 | **印刷标记** | 四角对位标记与 CMYK 色块 |
| 冲印与装裱 | **暗房样片** | 黑色外框、米白相纸与红色 PROOF 印章 |
| 冲印与装裱 | **接触印样** | 上下齿孔、白色细边与画格编号 |

## 常见问题

**网页能导入和导出照片吗？**

网页用于查看模板效果。导入本地照片、读取 EXIF 和导出成品需要桌面版。

**每个模板都能调整所有参数吗？**

不同模板有各自的排版规则，面板只展示该模板支持的控制项。焦距、光圈、快门与 ISO 由同一个「参数」开关控制。

**预览与导出会完全相同吗？**

两者共用 SVG 排版描述。预览使用浏览器绘制，导出由 Rust 渲染；不同渲染环境在抗锯齿等细节上可能存在差异。

**如何更新应用？**

点击顶部版本徽章可前往 Releases 获取最新安装包，下载后手动安装更新。

## 本地开发

### 环境准备

- [Bun](https://bun.sh/) 与 [Rust / Cargo](https://rustup.rs/)。
- CMake、NASM：用于编译 JPEG 处理依赖。
- macOS：Xcode Command Line Tools；Windows：Microsoft C++ Build Tools（C++ 桌面开发）与 WebView2。

系统依赖的完整说明见 [Tauri 2 官方安装指南](https://v2.tauri.app/start/prerequisites/)。macOS 可使用以下命令准备构建工具：

```bash
xcode-select --install
brew install cmake nasm
```

### 启动桌面开发版

```bash
git clone https://github.com/Junglepan/Painting-Box.git
cd Painting-Box
bun install --frozen-lockfile
bun run tauri dev
```

Tauri 会自动启动 Vite。生产打包使用 `bun run tauri build`，产物位于 `src-tauri/target/release/bundle/`。

### 仅预览网页

```bash
bun run dev
```

打开 `http://localhost:1420/` 查看模板展示页；`http://localhost:1420/?app=1` 可预览编辑器界面，桌面专属的导入与导出功能不可用。

### 常用检查

```bash
bun test
bun run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

运行完整 Rust 测试时，需为导出 smoke test 指定样图。macOS / Linux shell 示例：

```bash
PHASE2_SAMPLE_PATH="$PWD/public/images/preview-default.jpg" \
  cargo test --manifest-path src-tauri/Cargo.toml
```

修改 SVG 模板后运行 `bun run bake-svg-fixtures`，再检查 Rust 视觉回归结果；替换内置字体后运行 `bun run bake-font-metrics` 更新文字度量数据。

### 技术与项目文档

| 部分 | 技术 |
| --- | --- |
| 前端 | React 19、TypeScript、Vite |
| 界面与状态 | Tailwind CSS、shadcn/ui、Zustand |
| 桌面框架 | Tauri 2、Rust |
| 排版与渲染 | 前端生成 SVG，浏览器预览，Rust / resvg 导出 |
| 图像处理 | libjpeg-turbo、fast_image_resize、rayon；macOS HEIC 使用 sips |

- [更新日志](CHANGELOG.md)：已发布版本与进行中的改动。
- [项目方案](docs/PLAN.md)：产品目标、技术设计与迭代记录。
- [界面风格指南](docs/neumorphism-apple-style-guide.md)：界面规范。
- [协作指引](AGENTS.md)：代码约定与验证要求。

## 反馈与作者

遇到问题或有新的模板想法，欢迎提交 [Issue](https://github.com/Junglepan/Painting-Box/issues)。报告问题时，请附上系统版本、应用版本、所用模板、复现步骤和效果截图，便于定位。

**Junglepan · 土豆怪**

[GitHub](https://github.com/Junglepan) · [B 站 @土豆怪725](https://search.bilibili.com/all?keyword=%E5%9C%9F%E8%B1%86%E6%80%AA725&search_type=bili_user) · [小红书 @土豆怪](https://www.xiaohongshu.com/search_result?keyword=StudentPanbk&type=51) · [抖音 @土豆怪](https://www.douyin.com/search/914189405?type=user)

如果 Painting Box 帮你完成了喜欢的照片，欢迎点个 Star，也欢迎分享你的作品。

## 许可说明

项目标注为 MIT；仓库当前尚未包含独立的 `LICENSE` 文件。
