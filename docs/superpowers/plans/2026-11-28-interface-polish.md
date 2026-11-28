# 暗色与键盘交互修正

保持现有三栏、拟态视觉和参数功能；只处理浏览器审查确认的问题，不扩展功能或重设计布局。

- [x] `src/index.css`：移除控件中不适配暗色的固定浅背景，复用现有主题 token；检查分组标签、数字框、下拉与下凹容器对比。
- [x] `src/components/layout/help-dialog.tsx`：打开时聚焦弹窗、Tab/Shift+Tab 限定在弹窗内、关闭后恢复触发按钮焦点，保留 Esc/遮罩关闭。
- [x] `src/components/panel/frame-params-panel.tsx`：公共参数滑条、数字输入和开关关联可读中文名称，保持原有可见标签与操作行为。
- [x] 浏览器验证 1440×900 与应用最小窗口 1100×680 的亮暗模式；键盘不能误入模态背景，控件可按名称定位；无水平溢出。
- [x] `bun test`、`bun run build`，追加 CHANGELOG；不引入依赖。

修正前证据：`output/playwright/ui-1440-dark.png`、`ui-1100-dark.png`；弹窗连续 Tab 可进入背景“重置参数”；默认四组滑条/数字框缺少关联标签。

## 验证结果

- 前端 162 项测试、5840 次断言全部通过；生产构建通过。
- 浏览器逐项验证打开初始焦点、Tab/Shift+Tab 循环、Esc 关闭与恢复“使用说明”触发按钮；参数可按“主图占比”和“水印”定位。
- 两种窗口尺寸的亮/暗模式均无横向溢出。暗色分组文字为 `rgb(139,148,158)`，底色为 `rgb(33,38,45)`；亮色原值保持不变。
- 修正后截图：`output/playwright/verified-ui-{1440,1100}-{light,dark}.png`；详细结果：`verified-focus.log`、`verified-ui.log`。
- 既有 GitHub 最新版本接口在当前网络返回 403，版本徽章仍保留 Releases 链接回退；本轮未改更新网络策略。
