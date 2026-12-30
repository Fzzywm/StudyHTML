# StudyHTML 真机诊断说明

## 适用范围

`0.6.1-alpha` 的诊断模式用于收集华为 MatePad 上纵向空白、导入卡顿、滚动与手写性能、PWA 缓存和数据库写入证据。它默认关闭，不属于日常阅读流程，也不代表真机回归已经修复。里程碑 B 增加了能力矩阵、视觉视口底部差距、WebView 身份预留字段和单次记录多场景标记；里程碑 C 在 Android 壳中填入只读 WebView 提供者、版本、系统与 APP 构建身份。

## MatePad 操作流程

1. 通过 HTTPS 打开 Web/PWA 候选构建，或在 MatePad 安装 APK 后打开 APP，先在资料库确认页眉版本为 `0.6.1-alpha`。
2. 点击资料库操作区的“诊断”，再点击“开始记录”。
3. 关闭诊断面板，导入并打开同一份医学成像增强版 HTML，选择“信任并启用交互”。
4. 重现问题：例如左右侧栏全部收起、旋转屏幕、连续书写十分钟、快速切换工具或连续擦除。
5. 需要区分阶段时，打开“真机诊断”，选择“布局与侧栏”“滚动”“正文手写”或“独立笔记”，点击“标记场景”。同一次记录可以添加多个场景标记。
6. 回到阅读器顶部，点击活动图标打开“真机诊断”，点击“停止记录”。
7. 点击“导出 JSON”，将下载文件交给开发人员。若需要覆盖导入阶段，应在资料库中开始记录；若只复现阅读器内问题，可在阅读器中开始记录。

开始或停止记录不会重建 iframe。记录期间诊断面板每 500 ms 更新一次摘要，运行时布局快照约每秒一次；窗口尺寸、方向、侧栏和排版变化时会额外采集外层几何。

## 报告内容

- 应用版本、源码指纹构建标识、runtime 版本、User Agent、视口、方向、显示模式和安全上下文。
- CSS `dvh` 与安全区支持、IndexedDB、MessageChannel、Pointer Events、ResizeObserver 和 `getCoalescedEvents` 能力矩阵。
- `webView.provider` 与 `webView.version` 字段。Web 构建通常为 `null`；Android 壳在可信主页面脚本运行前注入只读身份，并记录 Android 系统信息与 APP 构建版本。
- 实际加载的 JS/CSS 哈希路径、Cache Storage 名称、Service Worker 控制状态、脚本 URL、scope、active/waiting 状态。
- 文件读取、文档分析、数据库导入、阅读器数据加载、文档复制、iframe 加载、READY、首个动画帧、首次输入、MathJax 完成和布局稳定事件时间。
- 外层 `reader-page`、`reader-workspace`、`document-stage`、`document-scroll`、`document-frame` 的矩形、客户区、滚动区、Grid 行列、侧栏状态、工具栏/通知/安全区占用。
- `viewportBottomPx` 与带符号的 `readerBottomGapPx`；正值表示阅读器底部与视觉视口底部之间还有空间，负值表示阅读器超出视觉视口。
- iframe 内部视口、`documentElement`、`body`、正文根节点和批注 SVG 的尺寸与滚动范围，最后一个正常内容元素位置。
- 帧间隔中位数、P95、最大值、超过 33/50 ms 的数量，长任务数量与有限条目，滚动/手写分开统计。
- React 渲染、`resize`、`renderAll`、`renderDraft`、滚动高度读取、消息、节点和批注节点计数。
- 手写笔/触摸/鼠标的指针类型、压力范围、最大事件间隔和合并事件数量。
- 数据库写入耗时、笔划提交队列长度、批次/事务次数、已保存笔划数和保存耗时。
- 有界场景标记时间线，可在一次报告中区分布局、滚动、正文手写和独立笔记。
- 正文、独立笔记、滚动、布局等诊断场景；Android 报告还可区分 WebView 提供者和实际版本，不把模拟器结果当作 MatePad 结果。
- 浏览器支持的 JS 堆内存估算；不支持的接口会列入 `unavailable`，不会伪造数值。

## 容量与隐私边界

诊断只在按下“开始记录”后采样。默认最多保留 300 个事件、1200 个帧样本、100 条长任务、120 个运行时快照、120 个外层布局快照和 100 个场景标记；超出后丢弃最旧记录。

报告不包含教材正文、标题、文件名、课程名、文档或 revision ID、笔划 ID、笔划坐标、笔记内容、备份 JSON 或 IndexedDB 内容。环境信息仅保留应用资源路径，不记录用户 HTML 的 URL。导出前仍应检查报告，不要公开传播包含设备标识的 User Agent 等环境信息。

## 2026-12-10 MatePad 报告归档

用户提供的诊断 JSON 已由 ChatGPT 完成分析，结论支持有条件通过个人日常试用。报告来自 Huawei MatePad / HarmonyOS 4.2.0 / Huawei Stylus，WebView 提供者为 `com.huawei.webview`，版本 `114.0.5.302`，UA Chromium 标识 `114.0.5735.196`，未受 PWA Service Worker 控制。

归档摘要：最近 1200 个帧间隔的中位数为 8.32 ms、P95 为 24.95 ms、最大 108.18 ms；正文实时笔迹渲染平均约 2.02 ms，独立笔记约 3.83 ms；存在 27 次长任务，最长 769 ms；数据库异步写入最长约 1421.3 ms，不等同于主线程连续阻塞；诊断结束时待完成写入与待保存笔迹均为零。布局采样未发现阅读器高度异常、双侧栏收起底部留白或批注层高度不匹配。

限制仍然有效：采样有上限、手写样本不足、缺少滚动专项帧样本、初始载入耗时未完整采集。本次只归档已有分析，不重新获取诊断文件，也不启动额外性能调查。完整表格见 [Android 验收说明](android-acceptance.md)。

## 限制

- 桌面 Chromium 与平板视口测试只能验证采集链路和 Web 平台行为，不能替代尚未覆盖的 MatePad、HarmonyOS、夸克浏览器和 M-Pencil 真机项目。
- `PerformanceObserver` 长任务、`visualViewport`、Cache Storage、Service Worker 和 JS 堆内存接口在部分浏览器中不可用；报告会明确标记。
- 诊断采样本身会带来少量开销。性能结论应比较相同设备、相同教材、相同笔迹量和相同视口下的记录，不能把不同环境的数据直接相减。
- 若报告在阅读器外开始，文件名不会进入报告，但文件选择、分析、导入和打开阶段会被记录；若在阅读器中开始，则只记录之后的阶段。

## 0.8.0-alpha 新增手写与导航诊断字段

- **手写输入链路计数**（位于 `runtimeSnapshots[].counters` 与外层 `counters`，仅记录脱敏聚合计数，不记录正文、元素 ID 或笔迹坐标）：
  - `hw-pointerdown`：接收到的 pointerdown 总数
  - `hw-accepted`：通过全部检查并接受起笔的次数
  - `hw-rejected`：被拒绝的起笔总数
  - `hw-reject-locked` / `hw-reject-not-ready` / `hw-reject-pointer-type` / `hw-reject-route-blocked` / `hw-reject-active-input` / `hw-reject-no-annotation` / `hw-reject-interactive` / `hw-reject-occluder` / `hw-reject-anchor` / `hw-reject-coord`：拒绝原因分类
  - `hw-reject-target-{no-annotation|button|link|slider|input|summary|other}`：路由模式下被拦截目标的通用类别
  - `hw-pointercancel` / `hw-lost-capture` / `hw-draft-created` / `hw-commit`
  - `hw-save-ok` / `hw-save-fail`（外层 `counters`）
- **目录导航阶段耗时与计数**（位于 `timings` / `runtimeSnapshots[].timings` / `counters`）：
  - `nav-click-to-send`：点击目录到发出导航消息耗时
  - `nav-scroll`：连续文档 `NAVIGATE` 滚动触发耗时
  - `nav-route-render`：动态路由 `navigate()` 到 `reportRouteReady()` 耗时
  - `nav-layout-restore`：路由就绪后的遮挡刷新与覆盖层尺寸恢复耗时
  - `nav-stroke-load`：笔迹加载与渲染耗时
  - `nav-total`：点击目录到新路由恢复可书写状态总耗时
  - `nav-deduped`：同目标或同路由重复点击去重次数
- 关闭诊断时，运行时会立即刷新最后一份快照再关闭计数器，避免丢失停止记录前 1 秒内的事件。
