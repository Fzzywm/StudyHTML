# StudyHTML

StudyHTML 是一个本地优先的交互式 HTML 笔记阅读器。前几阶段已实现隔离导入、手写批注、IndexedDB 持久化、组合搜索、复习调度、JSON 备份恢复和教材版本管理；第五阶段增加 PWA 应用外壳、离线缓存、确认式更新和平板布局兼容性，里程碑 C 增加独立 Android alpha APK。

当前包含 Web/PWA 候选和 Android alpha 技术验证构建，不包含 HarmonyOS NEXT 原生实现、PDF、多资源 ZIP 教材导入、便携式 HTML/ZIP 导出或云同步。数据库仍为 Dexie v4，没有新增表或迁移。

Android `0.6.0-alpha` 已完成里程碑 C 独立源码/APK 审查（有条件通过）和里程碑 D MatePad 个人日常试用验收（有条件通过）。已验收源码提交为 `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`，构建标识为 `d2b6a99-43da4d445027`；后续文档归档提交与构建提交明确区分。用户于 2026-12-13 报告 `0.6.1-alpha` MatePad 验证正常，版本代码为 `2`。当前另行授权的 `0.7.0-alpha` 动态路由 MVP 使用版本代码 `3`，不覆盖历史 APK 和验收记录。alpha 标识保留，不代表公开稳定版发布验收。

本仓库是经过隐私清理的独立源码快照，不继承原始开发历史，也不包含私人教材、笔记、诊断原始数据、签名材料或 APK。原始基线、排除范围和维护边界见 [私有托管说明](docs/hosting.md)。

当前 Web/PWA 候选版本：`0.5.3-dev`，尚未正式发布。Android 当前交付候选：`0.8.1-alpha`，包名 `com.studyhtml.app`，version code `5`；此前 `0.8.0-alpha` 保持 code `4`，`0.7.0-alpha` 保持 code `3`，用户已验收的 `0.6.1-alpha` 保持 code `2`，历史 `0.6.0-alpha` 保持 code `1`。资料库页眉会显示小字版本号，用于确认部署页面或 APK 是预期构建；诊断报告还会记录源码指纹构建标识、runtime 版本、已加载资源哈希和 Service Worker 状态。

`0.5.2` 主要优化阅读器性能：双侧栏同时收起时 iframe 占满可用宽度；阅读模式按需创建手写层；打开已有资料复用内存中的预处理模板；大型内联 MathJax 在阅读器就绪后启动；滚动进度直接更新进度条；笔记草稿按动画帧合并渲染。这些优化不改变隔离模型、Dexie v4 数据结构或本地存储内容。

`0.5.3-dev` 为里程碑 B 稳定化候选：补充动态视口回退、修正正文 SVG 批注层溢出、限制 Service Worker Shell 缓存覆盖、加强 iframe 通信撤销，并避免所有权校验重复读取完整 revision HTML。诊断模式保持默认关闭、有界采样，新增能力矩阵、视觉视口底部差距、WebView 身份预留字段和单次记录多场景标记。B 的独立审查已完成；B.1 根据审查补足更新前最终保存、iframe 导航兜底和审查包完整性校验，并获得允许进入 C 的有条件独立通过。Web/PWA 正式发布与 PWA 真机验收仍未完成；Android APK 的里程碑 D 验收结果见下段。使用流程见 [真机诊断说明](docs/diagnostics.md)。

`0.6.0-alpha` 在相同 Web 核心外增加 Kotlin Android WebView 壳，通过 `WebViewAssetLoader` 提供固定本地 HTTPS origin，不依赖 Netlify 或其他外部服务器。Android 使用 AndroidX WebKit 安全消息和 SAF 文件选择器，不向导入 HTML 暴露高权限接口，也不注册 Web/PWA Service Worker。构建、签名、安装和迁移见 [Android 构建说明](docs/android-build.md)，模拟器证据与真机门禁见 [Android 验收说明](docs/android-acceptance.md)，安全边界见 [原生应用架构](docs/native-app-architecture.md)。

`0.6.1-alpha` 将资料删除、非当前版本删除、正文批注清空和独立笔记当前页清空改为可信 React 确认弹窗，避免 Android WebView 未配置 `WebChromeClient` 时抑制 `window.confirm`。弹窗支持取消、关闭、Esc 和 Android 返回键；确认后重新校验目标快照，忙碌期间禁止重复提交，失败时显示错误并允许重试。清空批注保留撤销，并在删除前排空待保存写入、取消活动笔划，防止残留保存回写。正文清空还通过显式回执确认取消完成，只清除已成功持久化删除的目标笔迹，保留并发新增笔迹和草稿。

`0.7.0-alpha` 新增显式声明的动态路由教材适配。教材通过静态 JSON 清单提供章节目录，StudyHTML 与教材自身目录双向导航，正文笔画按路由隔离，重启后恢复最后路由及阅读位置。未声明协议的连续文档继续使用原适配器；无效 routed 清单明确失败，不回退到可能错位的普通阅读。协议、适配指南和合成样本见 [动态路由协议](docs/routed-html-protocol.md)、[适配指南](docs/routed-html-adaptation-guide.md) 和 `tests/fixtures/routed.html`。

`0.8.0-alpha` 面向实际学习体验与手写系统完善：
- **标题栏防穿透裁剪**：基于缓存的固定/粘性标题栏与显式 `[data-studyhtml-occluder]` 区域，对正文 SVG 笔迹层（含活动草稿与已提交笔迹）进行矢量 `clipPath`（不透明）或 `mask`（半透明）遮挡，滚回可见区域后完整恢复，不修改或删除已保存笔迹。
- **特殊正文区域书写与诊断增强**：将 SVG 子节点与 MathJax 公式收敛到可见宿主锚点，动态路由模式下支持从非 ASCII/无效内层 `id` 向上回退到合法锚点；全模式尊重 `[data-studyhtml-no-annotation]`；新增轻量有界的手写拒绝原因计数与保存结果计数（诊断默认关闭，不记录正文或笔迹坐标）。
- **目录导航性能优化**：大型连续文档远距离跳转改用即时跳转（`auto`），保留短距离平滑滚动；相同路由重复点击去重，跳过空覆盖层重绘，并新增目录导航各阶段计时诊断。
- **普通笔与荧光笔直线模式**：工具栏新增直线模式开关，普通笔与荧光笔各自独立记忆（默认均为自由手写），正文与独立笔记页共享 2 点直线几何逻辑，完全兼容橡皮擦、撤销、重做、清空、备份与动态路由隔离。
- **左右侧边栏全局默认设置**：在资料库“设置”弹窗中提供左侧章节目录与右侧独立笔记的默认展开开关，默认均为关闭；阅读会话内手动开关不会改变全局默认，升级后旧版设置默认收起。

## 许可证与隐私说明

- **开源许可证**：StudyHTML 项目自有源码采用 [MIT License](LICENSE) 公开发布，版权归 `Copyright (c) 2026 Fzzywm` 所有。该授权仅覆盖本仓库中权利人有权授权的项目源码与文档，不扩展至用户私人教材、第三方课程资料、第三方版权资源、签名密钥或用户个人学习数据。
- **第三方依赖**：Web 运行时依赖包括 React 19（MIT）、Dexie 4（Apache-2.0）、lucide-react（ISC）；开发工具与构建依赖共 218 个包（MIT: 193、Apache-2.0: 10、ISC: 9、BSD-2-Clause: 2、BSD-3-Clause: 2、CC-BY-4.0: 1 [`caniuse-lite`]、MIT-0: 1 [`@csstools/color-helpers`]）。Android 依赖为 AndroidX Activity / WebKit 与 Kotlin Coroutines（Apache-2.0）。第三方依赖均保留各自原有许可证及版权声明。注：`android/app/build.gradle.kts` 打包时排除了 `META-INF/LICENSE*` 与 `META-INF/NOTICE*`。
- **隐私声明**：本仓库不包含任何私人教材、真实学习笔记、真实备份、真实诊断记录、个人截图、签名密钥或凭据。公开测试仅使用完全合成的 HTML 样本。

## 环境要求

- Node.js 20 LTS 或更新版本
- 支持 IndexedDB、Pointer Events 和 `postMessage` 的现代浏览器
- 首次运行 Playwright 测试前需要安装 Chromium
- PWA 注册需要 HTTPS 或 localhost 安全上下文；局域网 HTTP 仍可使用导入、阅读和本地保存

## 安装与启动

```powershell
npm install
npm run dev
```

开发服务器默认监听 `0.0.0.0:5173`。在浏览器打开终端输出的地址即可。

## 构建与部署

```powershell
npm run build
```

构建结果位于 `dist/`。将 `dist/` 内容部署到静态 HTTPS 服务器根路径即可。阅读器不会把用户教材上传到服务器，教材和笔记只保存在当前浏览器的 IndexedDB 中。Service Worker scope、MIME、缓存头、混合内容和 HTTP 回退要求见 [部署说明](docs/deployment.md)。

清除浏览器站点数据会删除本地资料库和笔记。重要数据请先在资料库使用“备份 JSON”导出本地备份；备份文件上限为 100 MB，仅包含 StudyHTML 数据，不包含便携式 HTML 或 ZIP 导出。

## Android Alpha

当前交付目标为 `artifacts/android/StudyHTML-0.8.1-alpha.apk`。它打包全部 Web 资源，首次安装后可离线启动；包名为 `com.studyhtml.app`，version name 为 `0.8.1-alpha`，version code 为 `5`。原 `StudyHTML-0.6.0-alpha.apk`、`StudyHTML-0.6.1-alpha.apk`、`StudyHTML-0.7.0-alpha.apk` 和 `StudyHTML-0.8.0-alpha.apk` 保留不覆盖。签名证书 SHA-256 为 `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`，私钥和密码不进入 Git、APK 或审查包。

以下命令用于 `0.8.0-alpha` 构建与校验。构建前必须提交全部源码和文档，使用原长期签名：

```powershell
.\scripts\build-android.ps1 -VersionCode 5
.\scripts\verify-apk.ps1 -ApkPath .\artifacts\android\StudyHTML-0.8.1-alpha.apk -ExpectedCertificateSha256 bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380
adb install -r .\artifacts\android\StudyHTML-0.8.1-alpha.apk
```

APK 与 PWA 可并存，但两者 IndexedDB 存储独立。从 PWA 迁移时，先在 Web/PWA 导出“备份 JSON”，再在 APK 中使用“恢复备份”。0.7.0-alpha 导出备份版本 2，并继续读取旧版版本 1；旧版会明确拒绝版本 2，不会静默丢失路由字段。备份保留原始 HTML、文档和 revision、锚点、正文矢量笔迹、独立笔记、复习状态、阅读进度和现有格式支持的设置。覆盖更新必须保持相同包名和签名，并提高 version code；不要通过卸载来绕过更新失败，否则会删除本地数据。

Android alpha 已通过自动化验证、签名 APK 校验、干净卸载/重装、飞行模式与无活动网络下的离线启动、合成 v1 备份恢复，以及重开文档后仍可见的持久化五点 Android stylus 笔迹检查。更早的模拟器证据另记录强制停止后冷启动恢复和同签名 v1→v2 覆盖更新。生命周期与 SAF hardening 提交 `10c32f5` 通过 TypeScript、Vitest 237/237、审查脚本 10/10、Playwright 137 通过/1 跳过和 Kotlin 原生测试 23/23；当前源码 debug 包另验证了后台返回后继续手写、543 ms Home-to-`STOPPED`、冷启动笔迹保留和 `scrollY=200` 恢复。最终 APK 与里程碑 C 审查 ZIP 从已验收源码 `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` 生成，构建标识为 `d2b6a99-43da4d445027`，精确 APK 哈希记录在被忽略的 `artifacts/android/StudyHTML-0.6.0-alpha.json`。

ChatGPT 独立源码/APK 审查已返回有条件通过。2026-12-10 的 MatePad / HarmonyOS 4.2.0 / Huawei Stylus 验收完成 17 项中的 16 项，用户接受初始加载及正文书写偶发轻微卡顿，整体有条件通过个人日常试用。已验证首次离线启动、医学教材导入、七个交互演示、公式、侧栏布局、独立笔记、横竖屏切换、笔迹持久化、强制停止恢复、JSON 导入导出及原 PWA 备份迁移。模拟器 QA 使用 version code `1` 到 `5`，交付 code 仍为 `1`。详见 [Android 验收说明](docs/android-acceptance.md)。

## 测试

```powershell
npm run test
npm run test:review
npm run build
npx playwright install chromium
npm run test:e2e
```

两个大型教材专项浏览器测试需要使用者自行提供本地样本。默认路径为被忽略的 `local-test-data/medical-textbook.html`，也可通过 `STUDYHTML_TEST_TEXTBOOK` 指定其他本地路径。样本缺失时对应测试会按条件跳过并记录原因，不能标记为通过；本仓库不提供该私人样本。

为已授权的提交范围生成审查包：

```powershell
npm run review:package -- --base <approved-base> --name <review-name>
# 解压 ZIP 后：
npm run review:verify -- review-artifacts/extracted/<review-name>
```

脚本会生成所选提交范围的 diff、构建清单和精简 ZIP。它用 Git 跟踪清单校验源码和测试文件完整性，并排除 `.git`、`node_modules`、浏览器/Gradle/npm 缓存、SDK、构建输出、私人数据和签名文件。解压校验检查文件清单、哈希、`dist` 引用资源和构建标识。APK 独立交付，不重复放入审查 ZIP；当前 APK SHA-256 和 source HEAD 只写入被忽略的 `artifacts/android/StudyHTML-0.7.0-alpha.json`。输出位于被 Git 忽略的 `review-artifacts/`。

端到端测试会启动 Vite production preview，直接验证 `dist/` 中的 Web App Manifest、Service Worker 注册与激活、离线刷新、哈希资源缓存、导航回退、确认式更新、IndexedDB 跨更新保留、HTTP 非安全上下文回退和平板触控命中区域。`0.5.2` 覆盖双侧栏收起满宽、阅读模式懒加载、按需锚点恢复、大型 MathJax 延迟启动、目录偏移缓存和笔记草稿动画帧合并。`0.5.3-dev` 增加动态视口回退、SVG 覆盖层收缩、Shell 缓存保护、iframe 意外导航撤销、诊断能力/场景标记以及既有医学教材、适配器、资料库、备份恢复、复习和 revision 隔离回归。

局域网 HTTP 地址不支持 Web Crypto 的 `crypto.subtle`，也不会注册 Service Worker。阅读器会使用内置 SHA-256 回退计算内容哈希，并显示“离线缓存不可用”提示，因此导入、阅读和本地保存仍可正常使用；正式部署应使用 HTTPS。

## 使用方式

1. 在资料库点击“导入 HTML”或拖入 `.html` / `.htm` 文件。
2. 陌生文件选择“安全阅读”；需要课程演示、Canvas 或公式脚本时选择“信任并启用交互”。
3. 阅读模式用于滚动和操作网页控件；书写模式允许手写笔和鼠标直接批注正文，并会关闭浏览器平移以避免笔画被手势吞掉。
4. 智能模式允许手写笔批注，同时把手指触摸留给滚动和网页控件。“手指书写”关闭时，普通触摸不会生成笔划；只有设备把手写笔正确上报为 `pen` 时才能稳定区分手指与手写笔。
5. 工具栏可切换正文与笔记页、普通笔、荧光笔、橡皮擦、颜色、笔宽、撤销、重做和清空；选择橡皮擦后可调整大小，正文和笔记页都会显示圆形擦除位置。
6. 独立笔记按目录项自动分页，切换目录或阅读位置会同步切换笔记页，也可以在笔记栏顶部手动选页；手动选择会随文档和 revision 保存并在刷新后恢复。当前目录未匹配的旧笔记页会保留并标记“未匹配”，不会静默删除。复杂页面无法可靠识别结构时，正文改用固定布局区域批注，独立笔记页仍可使用。
7. 顶部可切换固定排版与自适应阅读；横屏下目录和笔记栏可以独立收起，竖屏下仍以抽屉显示。目录支持按层级折叠，笔记栏宽度可拖动调整。
8. 阅读器顶部可直接切换已导入资料；返回、切换、页面隐藏或退出前会主动刷新并等待保存当前阅读位置。
9. 资料库搜索会规范化多个关键词，并与课程、最近阅读、收藏和待复习筛选组合；结果计数通过 `aria-live` 播报，无结果时显示明确空状态。
10. “复习”按当前 revision 的知识点显示待复习、学习中、已掌握和全部列表。标记“需复习”会立即到期；标记“已掌握”会按 1、3、7、14、30、60 天间隔安排下次复习，并可从列表直接跳到对应知识点。
11. “备份 JSON”导出 documents、revisions、anchors、strokes、notePages、textNotes、studyStates、readingProgress 和 settings。恢复前会严格校验并显示冲突；可选择保留本地冲突项或用备份覆盖冲突项，未匹配的本地数据不会被删除，写入失败会整体回滚。
12. 在“管理资料”中可导入新版本、切换当前版本或删除非当前版本。每个版本拥有独立的笔迹、笔记页、学习状态和阅读进度；切换版本会恢复该版本的安全/交互模式、适配器和统计信息。删除版本前必须明确确认。
13. 旧版单独导出的 JSON 可先导入对应 HTML，再在资料库选择“导入旧 JSON 笔记”并指定目标文档。所有知识点身份必须匹配，否则不会写入任何数据；同一份 JSON 重复导入到同一文档会被拒绝。
14. Web/PWA 资料库页眉的“版本 0.5.3-dev”和 Android 的“版本 0.7.0-alpha”用于核对当前候选构建；诊断报告中的构建标识、资源哈希、WebView 身份和缓存名称可进一步确认实际运行版本。
15. Web/PWA 首次通过 HTTPS 或 localhost 打开后，Service Worker 会缓存应用外壳和带哈希静态资源；Android APK 不注册该 Service Worker。发现新版本时只在页面内显示提示；存在未解决写入时更新按钮保持禁用，用户确认后才会激活并重新载入。缓存升级不会删除 IndexedDB 资料。
16. 需要排查真机回归时，在资料库或阅读器打开“诊断”，按“开始记录 → 重现问题 → 停止记录 → 导出报告”操作。记录过程中可用场景选择器和“标记场景”区分布局、滚动、正文手写和独立笔记；诊断默认关闭，报告不包含教材正文、文件名、笔迹坐标或笔记内容。
17. 动态路由教材需要在交互模式下使用。原生目录和教材自身目录都会经过保存冲刷与输入隔离；无稳定正文锚点的路由仍可阅读，但正文书写关闭。安全模式不执行路由脚本。

## 安全模型

- 导入文档运行在 `sandbox="allow-scripts"` iframe 中，没有 `allow-same-origin`。
- 原文默认进入安全模式，脚本、事件处理器、框架、刷新、危险 URL 和非页内片段导航会被移除。
- 交互模式保留原文课程脚本，但仍受严格 CSP 限制，不能访问阅读器数据库。
- 父子窗口通过一次性会话、nonce、来源校验和 `MessageChannel` 通信；首次加载只建立一次通道，非预期导航会永久撤销本次通信。
- 外部网络资源不会被加载；检测到缺失资源时会明确提示。
- 陌生 HTML 默认安全模式；不会为了访问 DOM 而取消 sandbox 隔离。
- Android 高权限文件操作只允许固定本地 HTTPS 主页面的主框架通过 AndroidX WebKit 安全消息调用；子框架、非法来源、未知操作和超限消息会被拒绝，不安全桥接不可用时安全失败。

## 项目结构

```text
src/
  core/        文档分析、适配器、协议、复习调度、备份校验、旧状态迁移
  storage/     Dexie 数据库、仓储、备份恢复和版本管理
  runtime/     iframe 内运行环境、共享手写核心、坐标和笔划逻辑
  components/  资料库、阅读器、复习对话框、工具栏、笔记画布
  diagnostics/ 默认关闭的真机诊断记录、环境与布局采集
  platform/    Web/Android 平台检测、文件适配器和受限消息桥接
  pwa.ts       安全上下文注册、更新门控、离线与存储压力状态
android/       Kotlin WebView、安全消息、SAF、生命周期和原生测试
tests/
  fixtures/    静态与 Canvas/SVG 测试资料
  e2e/         Playwright 浏览器验收
docs/          差距审计、架构、规格、兼容性和测试报告
```

## 已知限制

- PWA 离线缓存只覆盖应用外壳和静态资源，不缓存用户导入的 HTML、备份 JSON 或 IndexedDB 内容。首次离线且外壳未缓存时会显示明确错误页。
- 清除浏览器站点数据仍会删除本地资料库和笔记；Service Worker 缓存升级不会主动清理 IndexedDB。
- 尚未实现 PDF、多资源 ZIP 教材导入、便携式 HTML 导出或 `studyhtml` ZIP 包。
- JSON 备份上限为 100 MB，只覆盖当前 IndexedDB 数据模型，不导出运行时 DOM。
- 新正文笔划使用锚点相对坐标，可跟随锚点宽度、字体和排版变化；旧版固定宽度笔迹与复杂页面固定区域回退仍只能降低重排影响，不能保证任意内容变化后精确对齐。
- Android alpha 已获得有条件独立审查和 MatePad 个人日常试用验收，但尚未通过公开稳定版发布验收。
- 初始加载及正文书写偶发轻微卡顿已被用户接受，但仍作为遗留体验限制保留，不声称已修复。
- MatePad 实际覆盖安装、长期使用、picker/parse 专项、极限大文件、生命周期失败确认及五秒销毁兜底风险仍未验证或未关闭。
- 原生子框架非法导航处理范围过大、原生文件读写可能阻塞 UI 线程，以及 Web/PWA 缓存隔离与更新时序问题保留为后续维护事项。
- 桌面和平板视口模拟测试仍不能替代未覆盖的真机项目；存储配额、长期压力和更广泛手写兼容性仍需专项验证。
- 医学教材导入超时未在诊断包中复现，根因尚未确认，不声称已修复。
- 动态路由第一版只支持稳定根容器内部替换，不支持 Shadow DOM、根容器销毁、复杂嵌套滚动或任意 SPA 自动适配；不保存每路由历史滚动位置，也不保留跨路由撤销历史。
- PWA 导航缓存隔离和更新激活时序/超时仍是 Web 正式发布前待办，不作为独立 APK 的阻塞条件。

详细说明见 [架构文档](docs/architecture.md)、[原生应用架构](docs/native-app-architecture.md)、[Android 构建](docs/android-build.md)、[Android 验收](docs/android-acceptance.md)、[文档规格](docs/document-spec.md)、[兼容性说明](docs/compatibility.md)、[部署说明](docs/deployment.md) 和 [真机验收清单](docs/huawei-matepad-checklist.md)。
