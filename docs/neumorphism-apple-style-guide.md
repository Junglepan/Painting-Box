# 拟态 x Apple 融合风格文档（v1.3 · Painting-Box 实践版）

> v1.0 通用理论（Apple 70% + 拟态 30%）。
> v1.1 引入"唯一下凹"等四条核心原则。
> v1.2 修订为**"下凹承载内容/数据区、工具区扁平"**。
> v1.3 面板内密度调优：**去除 `.label-raised`**（浮块标签），分类标签统一为 `.label-plain`；
> chip 统一"长款药丸"形（`h-[22px]` `rounded-full` `min-w-[36px]`，去除 `.chip-icon` 方形变体）；
> 单位符号（%）外置，数值样式全部 `tabular-nums` 对齐；预设/照片列表空态极简化。

## 1. 风格定位
以 **Apple 的清晰层级与克制秩序** 为骨架，叠加 **Soft UI（拟态）的轻触感**，
在工具类桌面应用中体现「专业工具感 + 现代系统感」，避免厚重拟物和低对比。

## 2. 视觉关键词
清爽 · 轻柔 · 克制 · 可操作感 · 高可读 · 系统级一致性

## 3. 核心原则（v1.1 新增 / 强调）

### 3.1 内容区下凹原则 🔑（v1.2 修订）
**「下凹（inset）用于承载内容/数据的展示区域」**，包括：
- 主画布 / 预览区
- 照片 / 素材 / 资产列表
- 模板库 / 预设库 / 导出队列
- 任何可滚动的结果展示面板

**工具 / 控制区保持扁平**，包括：
- 参数面板（滑条、色选、开关）
- 工具栏、header、footer
- 设置、弹层触发器

判断法：这块区域是"给用户看内容的"还是"给用户操作的"？
- 看内容 → 下凹（`.surface-inset`）
- 做操作 → 扁平

> 反模式：
> - 整个界面三栏都套 `card-apple`，造成"漂浮板堆叠"
> - 参数面板做成下凹（把工具区当内容区）
> - 所有区域都扁平，内容区失去焦点

实现：`.surface-inset`

### 3.2 同层级扁平布局
- 主框架不用卡片 / 盒子堆叠，而用 `.divider-v`（渐隐细线）分隔区域。
- 同层级组件共享页面背景渐变（`--background-gradient`），不各自开背景色。
- 只有交互控件（按钮、chip、输入框、缩略图）才保留微拟态凹凸。

### 3.3 Icon-first 引导
- 区域标题优先使用 **小图标 + 极简标签**（`h-3.5 w-3.5` icon + `text-[11px]`）。
- 操作按钮默认 icon-only（带 `aria-label` / `title`），仅高频核心操作配短文字。
- 空状态用图标 + 不超过 6 字提示，删除"从左侧选择照片或拖入图片文件"这类引导话术。
- 模板 / 预设 / 选项以 icon grid 呈现，hover/active 再辅以提示。

### 3.4 多层 Apple 阴影（取代单层拟态阴影）
Apple 质感的关键是**多层叠加**，而不是单一模糊阴影：

```
0 0 0 0.5px  → crisp hairline（边缘定义）
0 1px 2px    → contact shadow（接触阴影）
0 6-12px     → near-field（近场柔阴影）
0 16-28px    → far halo（远场环境光）
```

实现：`--shadow-apple-card`（平层卡片）· `--shadow-apple-elevated`（抬起层）·
`--shadow-apple-popover`（最高层）

### 3.5 主色染色阴影
主按钮不用中性灰阴影，改用**带主色染色**的多层阴影（让按钮"看起来会发光"）：

```css
--shadow-primary-raised:
  inset 0 1px 0 rgba(255,255,255,0.25),    /* 顶部高光 */
  inset 0 -1px 0 rgba(0,0,0,0.15),         /* 底部暗边 */
  0 2px 6px rgba(47,111,237,0.30),         /* 近场蓝染 */
  0 8px 20px rgba(47,111,237,0.22);        /* 远场蓝染 */
```

### 3.6 Apple 缓动曲线
`ease-out` 过于通用，改用 Apple HIG 风格的贝塞尔：

| 变量 | 曲线 | 用途 |
|------|------|------|
| `--ease-apple` | `cubic-bezier(0.32, 0.72, 0, 1)` | 默认过渡 |
| `--ease-apple-spring` | `cubic-bezier(0.2, 0.8, 0.2, 1.1)` | 弹性入场 |
| `--ease-out-expo` | `cubic-bezier(0.16, 1, 0.3, 1)` | 大位移 / 浮层 |

时长分档：**80ms**（pressed 反馈）· **180ms**（hover/color）· **220ms**（阴影/transform）·
**280ms**（卡片/面板）· **500ms**（入场动画）。

### 3.7 毛玻璃只用于下凹内容区
下凹区（`.surface-inset`）叠一层 `backdrop-filter: blur(24px) saturate(1.4)` + 半透明底色，
透出页面背景渐变，让画布 / 列表 / 模板库产生"嵌入玻璃槽"的层级感。

**工具 / 按钮 / 卡片禁止使用毛玻璃**：会与拟态质感冲突，且移动不透明背景的毛玻璃性能成本高。
小面积例外：`.label-inset`（下凹 pill）用 8px 轻 blur 让文字底色也有玻璃感，
作为参数名称的信息突出。

### 3.8 三层标签（section / plain / hint）（v1.3 修订）
参数面板内按层级拉开对比，避免所有标签"同样抢眼"：

- **`.label-inset`（下凹 pill）**：仅用于**可折叠分组标题**（如「布局」「背景」「文字」「显示项」）。
  半透明下凹底 + 8px blur；活跃时 `.label-inset-active` 切主色底 + 主色描边。
  语义："这是一个可折叠的大分类"。
- **`.label-plain`（朴素标签）**：分组内部的子类标题（如「边距」「字重」「颜色」「对齐」）。
  `text-[11px] font-medium text-muted-foreground`，不加背景不加描边。
  语义："这是分组下的一个子类"。
- **Slider hint**：滑条左侧单字 / 双字变量名（如「上」「右」「字号」「模糊」「浓度」）。
  `text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/75`，居中、无背景。
  语义："这是最细粒度的参数名，贴近滑条"。

原则：**分组标题 > 子类标题 > 滑条参数名** 形成视觉递减，避免 chip / pill / 标签互相打架。
数值输入 `.num-input` + 单位 span（外置）保持下凹 + 8px blur，和 slider hint 一前一后对齐。

> v1.2 的 `.label-raised`（凸起浮块）经实践后在小空间内过于抢戏，v1.3 已废弃。

### 3.9 单层 focus 环
放弃 `ring-offset` 双重描边（会产生"双线包围"的视觉噪音），改为：
```css
@apply outline-none ring-2 ring-ring/50;
```
半透明主色环既醒目又不抢戏。

## 4. 设计 Tokens（Painting-Box 实装）

### 4.1 颜色
| Token | 值 | 用途 |
|-------|-----|------|
| `--background` | `#EEF1F6` | 页面基础背景 |
| `--background-gradient` | 径向渐变（左上+右下主色淡染）| 页面实际 body 背景 |
| `--foreground` | `#1F2937` | 主文字 |
| `--muted-foreground` | `#6B7280` | 次文字 |
| `--primary` | `#2F6FED` | 主色 |
| `--accent` | `#DDE7FF` | 选中态底色 |
| `--success` / `--warning` / `--destructive` | `#2E9B57` / `#C58A1A` / `#C64B4B` | 状态色 |
| `--border` / `--input` | `#D7DCE6` | 分隔 / 边框 |

### 4.2 圆角
- 卡片 / 主面板：`14px`（`--radius`）
- 控件（按钮、输入、chip）：`6-10px`（`--radius-md` / `--radius-sm`）

### 4.3 阴影（见 `src/index.css`）
- 层级阴影：`--shadow-apple-card` / `-elevated` / `-popover`
- 拟态阴影：`--shadow-neu-raised` / `-raised-hover` / `-pressed` / `-inset`
- 主按钮阴影：`--shadow-primary-raised` / `-hover` / `-pressed`
- 选中环：`--ring-selected`（白描边 + 主色淡环双层）

### 4.4 字体
`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display",
"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`；
开启 `font-feature-settings: "ss01", "cv11"` 获得 SF 数字更紧凑字形。

## 5. 组件规范

### 5.1 面板容器
- 主框架 3 栏布局：**参数区（左）· 画布（中）· 辅助列表（右）**。
- 侧栏不加背景 / 阴影，直接用页面背景；栏间用 `.divider-v`（1px 渐隐线）分隔。
- **可变宽侧栏使用 `<ResizeHandle>` 替代 `.divider-v`**：4px 命中区 + hover 主色高亮 + 拖拽中切全局 `cursor: col-resize`；宽度 clamp 在组件层（如 200-400px）+ `localStorage` 持久化。
- 画布区统一使用 `.surface-inset`（下凹），内部内容可再叠 `--shadow-apple-elevated` 悬浮卡片。

### 5.2 按钮
- `.btn-neu`：次要操作 / 工具按钮，默认轻凸 → hover 微抬升 → active 轻凹。
- `.btn-primary`：主操作，用主色染色阴影，hover 略提亮度 `filter: brightness(1.04)`。
- Icon-only 按钮尺寸 `h-8 w-8 px-0`，必须配 `aria-label`。

### 5.3 输入 / 数值微调
- `.input-neu`：常态内凹，focus 用主色半透明环。
- `.num-input`：紧凑数字（`h-6 w-11 text-[11px] tabular-nums`）+ 半透明底 + `backdrop-blur(6px)` + 轻内凹阴影。
- **单位符号外置**：`%` `px` 等单位不再 overlay 在输入框内，作为独立 `<span>` 与 num-input 以 `gap-1` 并排，字号 `text-[10px] text-muted-foreground/70`。

### 5.4 选择控件（chip · v1.3 统一）
`.chip`：`h-[22px] min-w-[36px] rounded-full px-2.5 text-[10px]` 药丸形，轻凸 → hover 抬升 → `.chip-active` 染主色。
**不再保留 `.chip-icon` 方形变体**，所有 chip（含单图标开关，如联动锁）统一长款药丸形，保持视觉一致。
活跃时用 `--shadow-primary-raised` 主色染色阴影。

### 5.5 列表项
- 次要列表（如照片缩略图）：`inset` 阴影 + 1px 边框，选中态 `border-primary/60` + 卡片阴影。
- 主要列表（如模板 / 预设）：`.tile` 轻凸 → `.tile-active` 主色渐变底 + 选中环。

### 5.6 开关（Switch）
自定义 `h-5 w-9` 圆角轨道，选中切主色，拇指 `h-4 w-4` 带 1-3px 黑色小阴影。

### 5.7 滑块
原生 `<input type="range">` + `accent-primary`，值用 `tabular-nums` 右对齐显示，
小空间够用；需要自定义轨道时再替换为 shadcn Slider。

## 6. 交互与动效
- Hover：抬升 `translateY(-1px)` + 阴影从 `raised` → `raised-hover`。
- Active：`translateY(0) scale(0.98)` + 阴影切到 `pressed`，`transition-duration: 80ms`。
- Focus-visible：`ring-2 ring-ring/50`（单层）。
- 模态弹窗打开时聚焦内部控件，Tab / Shift+Tab 限定在弹窗内；关闭后恢复原焦点。保留可见滚动区的键盘入口。
- 滑条与数字框关联同一个可见中文标签，开关提供名称与 checked 状态；折叠分组提供 expanded 状态。
- 暗色控件底色与阴影使用主题 token，不沿用固定浅灰；分组标签、数字框、下拉与下凹内容区都需检查文字对比。
- 禁用：`opacity-55`，切 `shadow-neu-inset`，禁止 transform。
- 入场：`animate-in fade-in duration-500`；大跨度位移再叠 `slide-in-from-bottom-2`。

## 7. 排版 / 密度
- Header 高度：`h-10` ~ `h-11`。
- 面板内边距：`px-4`；折叠分组之间 `border-b border-border/40 py-2.5`；控件间 `gap-1.5` ~ `gap-2`。
- 三层字号分档：
  - 分组标题（`.label-inset`）：`text-[11px]` uppercase + tracking-wider + icon。
  - 子类标签（`.label-plain`）：`text-[11px] font-medium` 次文字色，不带背景。
  - Slider hint：`text-[10px] font-semibold uppercase tracking-[0.1em]` 居中，`muted-foreground/75`。
  - 数值（num-input / 单位 / 计数）：全部 `tabular-nums`，单位符号 `text-[10px] muted/70`。
- 空状态极简化：只保留必要操作按钮（如"保存当前参数"），删除装饰性图标与引导文案。

## 8. 禁止项
- ❌ 在**工具/控制区**使用下凹阴影（`.surface-inset` 只用于内容/数据区）。
- ❌ 每个面板都套 `.card-apple`（过度堆叠层级）。
- ❌ 双重 focus 描边（`ring-offset` + `ring`）。
- ❌ 区域标题全部用长文字 + 图标（优先 icon-led，再看是否需要文字）。
- ❌ 全局单一阴影变量（应按层级选择 card / elevated / popover）。
- ❌ 用 `ease-out` 作为唯一缓动（至少分入 Apple 三档）。
- ❌ 浅灰字配浅灰底（v1.0 已有，强调）。
- ❌ 阴影半径过大致糊边（v1.0 已有，强调）。
- ❌ 单靠颜色表达状态（v1.0 已有，强调）。

## 9. 一句话规范
> **"内容区下凹、工具区扁平；Apple 分层阴影定秩序，拟态微凹凸给反馈，
> 图标引导、文字克制、动效分档。"**

## 10. 参考实现
- CSS tokens & 组件类：`src/index.css`
- 三栏 + 底部画廊布局：`src/components/layout/app-shell.tsx`
- 下凹画布：`src/components/preview/preview-pane.tsx`（`.surface-inset`）
- 下凹数据列表：`src/components/photo-list/photo-list.tsx`（`.surface-inset`）
- 下凹模板库：`src/components/gallery/template-gallery.tsx`（`.surface-inset` + 横向滚动）
- 下凹预设库：`src/components/gallery/preset-gallery.tsx`（横向滚动 + inline 命名 + 持久化）
- 扁平工具区：`src/components/panel/frame-params-panel.tsx`（富滑条 + 直接数字输入 + 折叠分组）

### 照片列表筛选与多选（2026-11-28）

- 筛选、数量和批量操作放在列表上方的扁平工具区；照片结果保留 `.surface-inset`。
- 复选框表示批量勾选；卡片除复选框与操作区外均可切换预览，包括状态、错误文字与留白。文件名保留原生按钮用于键盘预览；批量勾选与预览独立。全选控件显示混合状态，隐藏勾选以文字计数提示。
- 单张操作区使用浅色语义背景与细边框，按钮间隙和内边距同属操作区，不切换预览；卡片悬停以轻边框提示可点击。
- 窄侧栏采用文件名/尺寸与状态/操作两行排布，宽度不足时操作区整体换行，保持按钮尺寸和状态可读性；弹层限制在侧栏实际宽度内。
- 明暗主题使用语义 token；失败原因、忙碌禁用和筛选空态不只依赖颜色。
