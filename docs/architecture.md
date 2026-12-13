# StudyHTML Architecture

## Phase 5 Scope

第五阶段在前四阶段稳定链路上增加 Web App Manifest、Service Worker、应用外壳与哈希资源缓存、确认式更新、离线状态和平板安全区/触控布局。本阶段继续复用隔离 iframe、适配器、手写运行时和事务存储，不引入账户、云服务、在线 AI、ArkTS、PDF 或 ZIP 教材格式。

当前 Web/PWA 候选为 `0.5.3-dev`，尚未正式发布；Android 当前交付候选为 `0.7.0-alpha`，version code 为 `3`，用户已验证的 `0.6.1-alpha` 保持 code `2`，历史 `0.6.0-alpha` 保持 code `1`。两者复用同一阅读器核心。Android 已完成里程碑 C 独立审查（有条件通过）和里程碑 D MatePad 个人日常试用验收（有条件通过）；当前执行用户明确授权的动态路由 MVP。Dexie 数据库版本仍为 `4`，本阶段没有修改数据库结构，也没有新增迁移。

`0.6.1-alpha` 新增可信 React `ConfirmDialog`，用于资料删除、非当前版本删除、正文批注清空和独立笔记当前页批注清空。确认前保存目标快照，确认时重新校验资料、版本、表面、笔记页和笔迹集合；清空前排空待保存写入并取消活动输入。`CANCEL_ACTIVE_INPUT` 必须通过严格会话、版本和无 payload 校验，runtime 处理后返回无 payload 的 `ACTIVE_INPUT_CANCELLED` 回执。正文清空先完成数据库删除，再发送仅包含已持久化目标 `strokeIds` 的 `CLEAR`；runtime 使用 `StrokeHistory.removeMany` 定向删除，不调用全量 `clear`，也不再次取消并发新增草稿。Android 壳通过 `OnBackPressedDispatcher` 向可信顶层页面派发可取消的 `studyhtml:back`，不配置 `WebChromeClient`，也不放开教材 JavaScript 弹窗。

`0.7.0-alpha` 新增 `RoutedHTMLAdapter`，只静态解析显式 `#studyhtml-route-manifest` JSON。清单提供稳定根容器、初始路由、全局学习单元 ID、路由 ID、标题、层级和可选正文目标锚点。未声明协议的文档继续使用 Standard、Generic 或 Legacy；声明无效时明确失败，不回退到普通阅读。动态模式使用受控导航状态机，在切换前关闭输入、取消活动笔划、冲刷旧路由保存，再等待匹配 `requestId`、`epoch` 和 `source` 的 `ROUTE_READY`。正文根容器保持稳定，路由只替换其内部内容。

## Component Boundaries

```text
React App
  ├─ LibraryPage
  │   ├─ Search And Filters
  │   ├─ Backup / Restore Controls
  │   └─ Revision Manager
  ├─ ReviewDialog
  ├─ PwaNotice
  ├─ Trust Dialog
  └─ ReaderPage
      ├─ HandwritingToolbar
      ├─ NoteCanvas
      └─ sandboxed iframe
          └─ reader-runtime

React App ── Dexie / IndexedDB
React App ── Service Worker / Cache Storage

Android WebView
  ├─ WebViewAssetLoader: https://appassets.androidplatform.net/assets/www/index.html
  ├─ React App ── Platform Adapter
  │   ├─ Web: file input / Blob download
  │   └─ Android: AndroidX WebKit safe messages ── SAF
  └─ Lifecycle Events ── Shared Final-Save Coordinator
```

React 父级拥有界面和数据库访问权限。导入文档不直接访问 `documents`、`revisions`、`strokes` 等表，只接收当前文档所需的设置和笔划。

Android 壳不渲染第二套原生阅读器 UI，也不把 IndexedDB 迁移到 SQLite。APK 内打包 Vite 产物，由 `WebViewAssetLoader` 通过固定本地 HTTPS origin 提供；Android 构建不注册 Web/PWA Service Worker。Web/PWA 与 APK 是不同安装和不同 IndexedDB 存储，`studyhtml-backup` JSON 是两者之间的迁移路径。0.7.0-alpha 导出版本 2 以保留路由归属，同时继续读取版本 1；旧版不支持版本 2，不会被静默截断。

## Import Pipeline

1. 用户选择本地文件。
2. `analyzeDocument` 通过 `RoutedHTMLAdapter`、`StandardAdapter`、`GenericHTMLAdapter` 或 `LegacyNotebookAdapter` 解析标题、目录、稳定锚点、批注模式、演示、Canvas/SVG、脚本、外部资源和旧版内嵌状态。routed 适配器只读取静态清单，不执行教材脚本。
3. 用户明确选择安全模式或交互模式。
4. `importDocument` 计算 SHA-256，创建 `documentId` 与 `revisionId`，把原始 HTML 原样写入 `revisions`。
5. 旧版内嵌状态迁移为当前文档作用域下的笔划、学习状态、进度和设置。
6. 打开阅读器时再次读取原始 revision，不在运行时 DOM 上二次导出。

`documentId` 表示资料身份，`revisionId` 表示具体内容版本，文件哈希用于识别相同内容。三者不互相替代。

## Adapter Layer

每个适配器返回确定性 `AdapterPlan`：

- `rootSelector`：正文容器。
- `outlineSelector` 与 `outline`：目录结构和稳定 ID。
- `anchorSelector`：正文锚点候选。
- `annotationMode`：`anchored` 或 `region`。
- `compatibilityNotes`：需要向用户展示的限制。

父级在生成 iframe 文档副本前应用同一计划，为目录和正文锚点补齐稳定 ID，并把计划注入运行时。运行时不会重新猜测文档结构。

`StandardAdapter` 使用 `[data-study-root]` 和可选的 `data-study-chapter` / `data-study-block` 标记；目录优先读取章节内标题，避免把整段正文放入目录。`GenericHTMLAdapter` 按 `main`、`article`、`.page`、`body` 的显式优先级选择根，识别 `h1` 至 `h6`，对缺少语义根且结构复杂的页面使用 `body-region-fixed-v1`。`LegacyNotebookAdapter` 按 `main .page`、`main`、`article`、`body` 的显式优先级选择根，保留 `.kp[id]` 和 `.kpt` 简洁目录，并继续支持旧版 `aN` 锚点。适配器在生成目录和锚点前会规范化重复源 ID，避免目录、锚点和笔记页身份冲突。

`RoutedHTMLAdapter` 的优先级高于其他适配器，但仅在清单节点存在时触发。`rootSelector` trim 后限制为 1 到 200 字符，且导入时必须唯一匹配稳定根容器。`prepare()` 不要求动态章节正文已经存在。runtime 在交互模式提供 `StudyHTMLRouter.register()`、`requestRouteNavigation()` 和 `reportRouteReady()`；教材自身目录与原生目录都进入同一父页面导航屏障。无 `targetId` 的路由可阅读和记录进度，但关闭正文书写；按钮、链接、表单控件和可编辑区域不能作为批注锚点。

## Platform Adapter

`src/platform/` 将文件选择、导出、生命周期和诊断能力限制在窄接口内。`detectPlatform()` 区分 `web` 与 `android`；Web 保留现有文件输入和 Blob 下载，Android 使用 SAF `OpenDocument` / `CreateDocument`。Android 文件读取由可信主页面分块拉取，导出按有界 Base64 块写入，避免把整个大文件编码成一条 WebView 消息。

HTML 选择上限为 50 MB，备份和诊断传输上限为 100 MB，导出块上限为 256 KiB。原生只接受自己签发、会过期的传输 token，不接受 JavaScript 提供的任意路径或 content URI。一次只允许一个活动传输，取消、失败或未完成传输会清理部分文件。SAF 导出在打开输出流前检查目标首字节；非空目标直接拒绝，避免 `"wt"` 截断已有用户文件。

## Isolation And Communication

iframe 使用：

```html
sandbox="allow-scripts"
```

由于没有 `allow-same-origin`，文档运行在不透明来源中，不能读取父级 DOM、localStorage 或 IndexedDB。

通信流程：

1. 父级在挂载 iframe 前安装窗口消息监听器。首次 `load` 只打开一个有界握手窗口，不直接发送凭据。
2. 运行时读取 bootstrap 后立即从 DOM 移除该节点，并发送包含 `sessionId` 和 `nonce` 的 `STUDYHTML_HELLO`。
3. 父级校验消息来源、不透明来源、会话和 nonce 后，只创建一次 `MessageChannel`，发送 `STUDYHTML_INIT` 并转移 `port2`。
4. iframe 校验 `event.source === window.parent`、`event.origin`、会话、nonce 和消息类型。
5. 后续消息只通过 `MessagePort` 传递，并再次校验协议版本、会话、操作类型和 payload。
6. 运行时在非持久化 `pagehide` 时发送 `DOCUMENT_UNLOAD`。文档销毁后浏览器可能把 `event.source` 置为 `null`，因此撤销路径只接受 `origin === 'null'` 且 session/nonce 有效的消息，并立即关闭端口、清除就绪状态且拒绝后续加载或问候。

重复 hello 不会重新建立通道。握手超过 3 秒未完成时关闭本次握手，迟到 hello 被拒绝。后续 `load` 事件由父级通过现有端口发起一次性随机挑战；原文档确认后保留通道，超时或握手期间再次加载则永久撤销。此兜底不依赖文档主动发出 `DOCUMENT_UNLOAD`，也不会重发初始化凭据；session/nonce 并非隔离同一 iframe 内任意交互脚本的安全边界。

沙箱 iframe 的来源是不透明来源，因此首次投递的 `targetOrigin` 使用 `*`。接收端的来源、会话和 nonce 校验不能被省略；`*` 只用于把初始化消息送进不透明来源窗口。

## Android Shell And Native Bridge

Android 使用 `WebMessageListenerCompat`，不使用 `addJavascriptInterface`。原生桥只接受同时满足以下条件的请求：

- `isMainFrame` 为 true，来源严格等于 `https://appassets.androidplatform.net/assets/www/index.html`。
- 消息版本、请求 ID、操作类型和 payload 形状符合协议。
- 操作位于文件/生命周期白名单内，并通过块大小、总大小、token、文件范围和频率限制。

子框架、不透明来源、非预期导航、重定向、畸形消息、未知操作和超限消息均被拒绝。AndroidX WebKit 安全消息不可用时 Activity 显示致命兼容性错误，不降级到不安全桥接。Manifest 不申请 INTERNET 权限，禁用明文流量、WebView file/content 访问和非本地网络请求。导入 HTML 不能通过可信主页面转发间接取得原生权限。

已验收应用身份为 `com.studyhtml.app`、`0.6.0-alpha`、version code `1`；用户已验证的 `0.6.1-alpha` 为 code `2`，当前 `0.7.0-alpha` 候选为 code `3`，保持同一 applicationId、本地 origin 和签名证书。签名证书 SHA-256 为 `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`。签名私钥和密码只保存在被忽略的本地文件中，不进入 Git、APK 或审查 ZIP。

## Document Copy And CSP

`buildDocumentCopy` 只修改解析后的副本：

- 安全模式移除脚本、事件处理器、框架、对象、刷新、外部样式表、危险 URL 和非页内片段链接导航。
- 交互模式保留课程脚本，但移除旧版 `notebook-enhancement-script/style`、旧工具栏和旧批注层。
- 两种模式都注入严格 CSP 和统一运行时。
- 使用 HTML 序列化保留 JavaScript 原始文本，避免把 `&&` 等运算符转义成 `&amp;&amp;`。
- 可信运行时在序列化后插入，以绕过 Chromium 对 `outerHTML` 中 nonce 属性的隐藏行为。

预处理模板缓存只存在于当前页面内存中，最多保留四份，键包含 `documentId`、`revisionId` 和信任模式。缓存命中后只克隆已清洗、已适配的 DOM，再注入本次打开的新 `sessionId`、nonce 和 bootstrap；不会复用安全令牌，也不会写入 Cache Storage 或 IndexedDB。打开已有 revision 时直接读取现有笔记页，运行时 `READY` 后再按真实目录补齐缺失页面，避免打开前重复完整解析 HTML。

交互模式下，超过 100 kB 且包含 MathJax 标记的内联经典脚本先在副本中惰性化。运行时发布 `READY` 并跨过一个动画帧后按原顺序激活这些脚本，再等待 MathJax 和字体完成。公式与七个课程演示仍使用原文脚本，安全模式仍在激活前移除全部脚本。

## Reader Rendering Performance

- 阅读模式不创建正文手写 SVG 和输入层；切换到书写或智能模式时按需创建。刷新只恢复已保存笔划引用的运行时锚点，不再遍历并标记数千个无引用 `div`。
- 进度消息在正文高度、窗口尺寸、MathJax 或字体变化时重建目录偏移缓存；普通滚动只使用缓存偏移。比例变化直接更新进度条 DOM，同一目录锚点内不触发 React 重渲染。
- 空笔迹状态的尺寸变化只更新覆盖层几何，不重建整组笔划。独立笔记草稿通过 `requestAnimationFrame` 合并，已提交笔划层使用 memo 组件，避免每次指针移动复制点数组并重绘全部历史笔划。
- 双侧栏同时收起时固定布局 iframe 使用 `width: 100%`；任一栏打开时仍保留 `1180px` 上限，避免改变医学 HTML 自身导航断点。
- 正文 SVG 覆盖层在测量真实正文高度时临时排除自身溢出，并缓存上一次宽高；内容折叠、侧栏切换或横竖屏变化时只在几何真正改变时写入尺寸，避免旧覆盖层高度反过来维持正文 `scrollHeight`。

## Storage Model

Dexie 数据库名为 `studyhtml`，当前版本 4，包含：

| Table | Purpose |
| --- | --- |
| `documents` | 资料身份、当前 revision、课程、适配器、批注模式、信任级别和统计 |
| `revisions` | 原始 HTML、内容哈希、创建时间、版本文件名/大小和运行时元数据 |
| `anchors` | 文档目录和锚点记录 |
| `strokes` | 文档与 revision 作用域的矢量笔划；routed 正文笔划额外携带 `routeId` |
| `notePages` | 固定逻辑尺寸的独立笔记页，可绑定目录锚点 |
| `textNotes` | 文本笔记 |
| `studyStates` | 掌握度、收藏、复习计划和资料级覆盖状态 |
| `readingProgress` | 每个文档与 revision 的阅读位置；routed 文档额外记录当前 `routeId` |
| `settings` | 阅读器设置、手动笔记页选择和旧版 JSON 导入标记 |

单条笔划仍按条写入；撤销、重做、橡皮擦和清空产生的多条变化使用原子批量事务。保存、删除和进度写入会在事务内重新校验文档、当前 revision、surface 与 notePageId 所有权，拒绝跨文档、跨版本、跨表面和跨笔记页写入。revision 归属校验通过现有 `documentId` 索引读取主键，不再把包含完整 HTML 的 revision 记录载入内存。父级只有在写入 promise 完成后才把状态切回“已保存”；失败时显示“保存失败”，回滚对应笔划并阻止携带未解决失败状态的导航。

`routeId` 是记录字段而非新索引。routed 正文笔划必须使用 `body-anchor-relative-v2` 和稳定首点锚点；非 routed 文档及独立笔记不得携带路由归属。删除接口接收可选的 `expectedRouteId`，动态模式下任一目标不属于该路由时整批拒绝，避免错误 ID 导致跨路由误删。旧的无路由正文笔划原样保留，不猜测、不迁移归属。Dexie 仍为版本 4，九张表和索引均未改变。

### Dexie v4 Migration

版本 2 到版本 3 的迁移增加 `documents.course` 索引并补齐 `course`、`annotationMode`、`compatibilityNotes` 默认值。版本 3 到版本 4：

- 将 `readingProgress` 索引扩展为 `id, documentId, [documentId+revisionId]`，支持同一文档多个 revision 的独立进度。
- 为旧 revision 补齐 `sourceFileName`、`size`、`metadata` 和 `notePageScopedIds`。
- 当前 revision 的元数据来自文档；非当前 revision 默认使用安全模式，切换到该版本时仍可恢复其原始运行时元数据。
- 按 `[documentId, revisionId, semanticAnchorId]` 合并旧版重复学习状态。掌握度和收藏/复习标志优先采用最新 `updatedAt` 状态，显式覆盖优先；同时保留最早到期时间、最近复习时间、最大复习次数和最新更新时间。
- 不删除未匹配的 anchors、strokes、notePages、textNotes、studyStates、readingProgress 或 settings。

手动笔记页选择保存在 `settings` 的 `note-page:<documentId>` 与 `note-page:<documentId>:<revisionId>` 记录中；恢复时会再次验证笔记页所有权。

## Library Search

资料库继续使用现有列表和筛选状态，不引入独立搜索服务：

- 搜索文本 trim、小写并按空白拆分为多个关键词。
- 所有关键词必须同时出现在标题、文件名、课程或适配器中。
- 课程、最近阅读、收藏和待复习筛选与搜索条件取交集。
- `useDeferredValue` 避免每次输入都阻塞列表渲染。
- 结果计数通过 `role="status"` 和 `aria-live="polite"` 播报。
- 无匹配结果时显示“没有匹配的资料”，并保留当前筛选条件供用户调整。

## Review Workflow

复习状态复用 `studyStates`，不新增平行表：

- 知识点状态包含 `mastery`、`review`、`dueAt`、`lastReviewedAt` 和 `reviewCount`。
- `legacy:<anchorId>` 与普通锚点 ID 视为同一知识点，更新时复用已有状态，避免重复记录。
- “需复习”立即设置 `mastery: learning`、`review: true`、`dueAt: now`。
- “已掌握”设置 `mastery: mastered`、`review: true`，按 1、3、7、14、30、60 天递增安排下次复习，之后保持 60 天。
- 学习中状态或缺少到期时间的已启用复习状态视为待复习。
- 资料库汇总当前 revision 的待复习、学习中、已掌握和知识点总数；资料级显式覆盖仍可覆盖对应汇总标志。
- 复习列表按当前 revision 加载，开始复习会打开当前版本并跳转到对应锚点。

## Backup And Restore

备份格式为 `studyhtml-backup`。0.7.0-alpha 导出版本 2，同时读取版本 1；两者都包含 `appVersion`、`databaseVersion`、`exportedAt` 和九表 `data`。导出与恢复均限制为 100 MB。

导出使用单个只读 Dexie 事务读取九表，避免并发写入导致跨表快照不一致。恢复流程：

1. 校验 JSON、格式、版本、应用版本、数据库版本和所有记录形状。
2. 拒绝高于当前 `db.verno` 的备份。
3. 校验 ID 唯一性、文档/revision 所有权、笔记页所有权、进度唯一性和学习状态语义唯一性。
4. 在单个读写事务中重新读取本地数据并计算冲突。
5. 用户选择“保留本地数据”或“使用备份数据”。
6. 写入缺失记录；冲突记录按策略跳过或覆盖。
7. 未匹配的本地记录保留，任何一步失败都会回滚整个事务。

版本 2 严格保留并校验 `Stroke.routeId`、`ReadingProgress.routeId` 和 routed 适配器元数据。版本 1 如果携带 routed 元数据或路由字段会被明确拒绝，避免把新数据静默降级成无归属数据。0.6.1-alpha 及更早版本只识别版本 1，因此会拒绝版本 2，而不是丢失路由信息。恢复时会按每个 revision 自身元数据判断路由归属，即使该 revision 已不是文档当前版本也不会误判。

阅读进度按 `[documentId, revisionId]` 识别语义冲突。如果备份进度 ID 与无关本地进度冲突，会重映射 ID 并计入冲突提示，不会覆盖本地行。学习状态按知识点语义键合并；本地重复状态会在恢复事务中合并，备份自身包含语义重复状态时会被拒绝。

## Revision Management

每个 revision 保存原始 HTML、哈希、文件名、大小和 `RevisionRuntimeMetadata`。元数据包含适配器、批注模式、兼容性说明、信任级别、外部资源和统计，保证切换版本时恢复正确的安全/交互行为。

- 导入新版本会创建新的 anchors、notePages 和命名空间，并立即可设为当前版本。
- 初始 revision 保留旧笔记页 ID；非初始 revision 使用包含 `revisionId` 的笔记页 ID，避免与初始页冲突。
- 各版本拥有独立 strokes、notePages、textNotes、studyStates 和 readingProgress。
- 切换当前版本只更新 `documents.currentRevisionId` 和从 revision 元数据派生的文档字段，不复制或覆盖旧版本批注。
- 所有日常写入继续要求目标 revision 是当前版本，阻止陈旧运行时跨版本写入。
- 删除仅允许非当前版本，UI 必须明确确认；事务会删除该版本的 anchors、strokes、notePages、textNotes、studyStates、readingProgress 和相关手动选页设置。

## Legacy JSON Import

旧版单独导出的 JSON 没有文档 ID，因此导入分为“选择文件”和“选择对应 legacy 文档”两步。校验要求：

- JSON 版本为 1，笔划、知识点、进度和时间字段形状有效。
- 目标文档适配器为 legacy。
- JSON 至少包含一个可用于验证身份的知识点。
- 所有被引用的知识点都存在于目标文档。

通过校验后，迁移笔划先使用 `<documentId>:legacy:<legacyId>`，独立 JSON 再加入 JSON 哈希与目标文档命名空间。重复检测、ID 冲突检查、缺失笔记页补齐、笔划/学习状态/进度写入和 `settings` 导入标记在同一个 Dexie 事务中完成。学习状态按知识点语义键合并到已有状态，避免内嵌状态加多份独立 JSON 造成重复。重复导入被拒绝，已有阅读进度不被覆盖，任一步失败都会回滚。

每个目录项对应一个稳定笔记页 ID，另保留通用页作为旧数据或未匹配内容。笔记笔划通过 `notePageId` 隔离；打开旧文档时会补齐缺失笔记页，不删除已有笔划。目录中不存在的旧笔记页继续保留并显示“未匹配”；缺少笔记页记录的旧笔划也继续保留，并在阅读器中明确提示。

## Coordinate Models

- 新正文自由笔迹：`body-anchor-relative-v2`。每个点记录锚点内的归一化横向位置 `anchorX` 与纵向偏移 `anchorOffsetY`，渲染时按当前锚点布局映射；锚点宽度、字体或自适应排版变化后仍保持相对位置。
- routed 正文笔迹：同样使用 `body-anchor-relative-v2`，但额外要求首点锚点位于当前路由声明的 `targetId` 内，并在创建时固定 `routeId`。隐藏、缺失或跨区域锚点失败关闭，不回退到正文固定坐标。
- 旧正文自由笔迹：`body-fixed-width-v1`。继续使用固定逻辑宽度和锚点纵向偏移渲染，不重写已有数据。
- 复杂页面回退：`body-region-fixed-v1`。笔迹固定在正文区域坐标中，页面显示重排后可能偏移。
- 独立笔记：`note-fixed-canvas-v1`。固定逻辑画布为 `980 × 1400`。
- 旧版正文笔迹：`legacy-anchor-normalized-v1`。保留原 `kpId` 与 `aN` 锚点，无法匹配时标记 `unmatched` 并继续保存。
- 橡皮擦大小是阅读设置中的直径值，范围 `8–80`；正文按屏幕像素计算，笔记页按固定逻辑画布换算。

`body-anchor-relative-v2` 改善锚点内部重排，但内容增删、锚点结构变化或浏览器缩放仍可能改变视觉位置。旧版固定宽度笔迹和固定区域回退继续保留原有兼容性限制。

## Runtime Responsibilities

iframe 运行时负责：

- 握手和消息校验。
- 目录、演示和 MathJax 就绪状态报告。
- 显式 routed 协议注册、受控导航、`requestId`/`epoch`/`source` 校验、10 秒超时、稳定根容器和目标锚点验证。
- 路由切换前取消活动输入、重置正文撤销历史，就绪后重接覆盖层与布局观察器，再加载当前路由笔迹。
- routed 笔迹加载、绘制、橡皮擦、撤销、重做和清空仅作用于当前路由；迟到进度按路由和纪元丢弃。
- 正文 SVG 覆盖层与旧版锚点层渲染。正文覆盖层绝对定位在正文容器内，由浏览器随文档原生滚动，不在每次滚动时重绘。
- 活动笔划实时渲染，避免抬手前看不到书写轨迹。
- 活动采样只更新草稿 SVG 组，已提交笔划节点在普通绘制过程中复用；布局变化或橡皮擦 pass 才重建必要的映射缓存。
- 锚点纵坐标按正文容器文档坐标回映射，保证滚动时笔迹跟随正文。
- 新笔划使用锚点相对坐标；旧 v1、legacy 和固定区域坐标保持兼容。
- 运行时标记 `aria-controls`、`hidden` 和 `details` 对应的折叠容器；新笔划优先落在折叠容器、其内部段落或折叠区外的最近稳定块上。旧版已锚定外层容器、但原始书写位置被折叠隐藏的笔划，渲染和橡皮擦命中检测都会跳过；外层锚点包含折叠内容时保留原始像素 Y 偏移，避免展开后拉伸。
- `ResizeObserver` 监听正文尺寸变化，在 MathJax、字体或响应式布局改变后更新覆盖层高度并重绘。
- Pointer Events、压感、合并采样、指针捕获和取消处理。
- 阅读、书写、智能模式的输入分流。
- 书写模式下的透明输入层、`touch-action: none` 和文字选择限制，确保手写笔直接写入正文。
- 可调半径橡皮擦与可见圆形光标。
- 橡皮擦命中检测把视口输入转换为与正文笔迹一致的文档坐标；旧版笔迹使用对应 `.kp-b` 层和 `aN` 锚点坐标，页面滚动后仍能准确擦除。
- 正文笔划历史、橡皮擦、撤销、重做和清空。
- 批量提交、批量删除和按失败 ID 同步历史；回滚不会清空无关撤销/重做记录。
- 历史命令携带实例 ID；写入成功后释放待回滚引用，失败时只恢复对应命令，并清理已离开历史栈且无在途写入的命令。
- 阅读位置报告与恢复。
- 响应 `REQUEST_PROGRESS`，在返回资料库、切换文档、页面隐藏或退出前主动上报最新滚动位置。

父级在导航前等待运行时进度响应和所有待写 IndexedDB 操作完成，避免快速离开时最后一笔进度尚未落库。

### Shared Final-Save Lifecycle

`src/core/final-save.ts` 提供统一保存入口，区分 `idle`、`preparing`、`freezing`、`draining`、`saved` 和 `failed`。普通笔迹、撤销/重做、删除、进度、设置、导入、恢复、旧 JSON、笔记页初始化和选页写入都经过该协调器。准备保存时冻结新输入，排空在途写入，成功后才允许后续生命周期操作；失败会解除锁定并显示明确错误。

Android pause/stop 与 PWA 更新准备复用该入口。Android pause/stop 不在 UI 线程等待；存在 SAF 传输时先等待传输空闲，再执行一次合并最终保存，最终保存成功或失败后都没有活动传输时才发送生命周期确认。`onDestroy()` 延迟销毁 WebView，直到全部生命周期请求确认或达到 5 秒安全超时；该超时是可能截断异常慢传输/保存的有界兜底。PWA 激活仍保留自己的锁定和取消语义。该协调器不改变 Dexie 事务、所有权校验或手写数据模型。

React `NoteCanvas` 对独立笔记使用固定逻辑画布，通过 `notePageId` 绑定当前目录笔记页。正文运行时和 `NoteCanvas` 共用 `handwriting-core` 的采样、压感、指针接受规则、坐标映射、橡皮擦命中检测和 `StrokeHistory`，避免两套行为逐渐偏离。两个输入表面都拒绝第二个活动指针，取消时丢弃未提交草稿。笔记页已提交笔划组件使用记忆化渲染，草稿单独绘制，避免每次采样重绘全部历史笔划。

## Error Handling

- 空文件、非 HTML 文件和超过 50 MB 的文件在入库前拒绝。
- IndexedDB 写入失败不会显示已保存。
- 保存失败按写入类型分别跟踪，进度失败不会被无关的笔划成功清除；导航前循环冲刷待写操作和新到达的进度。
- 多个进度冲刷串行执行，避免较旧的失败调用重新排队旧阅读位置。
- 批量写入失败只回滚受影响的笔划 ID，并保留其他并发成功结果与历史记录。
- 错误会话、未知操作和畸形消息被忽略。
- 外部资源被阻止并列出，不把文档描述为完全离线自包含。
- 旧版未匹配笔划保留在数据库中，并在阅读器提示。
- 旧版 JSON 身份不匹配、重复导入或非 legacy 目标在写入前拒绝。
- 备份格式、数据库版本、引用所有权或语义唯一性校验失败时不写入任何数据。
- 恢复事务失败整体回滚，UI 保持错误状态。
- 当前 revision 不可删除；跨文档或跨版本删除被拒绝。
- 打开、切换文档或切换版本失败会在当前界面提示，不会只写入不可见的状态。
- 动态清单无效、路由器未注册、导航失败、超时或无法确认实际路由时保持正文书写关闭并显示错误，不回退到普通连续文档阅读。

## PWA And Offline Shell

`src/pwa.ts` 只在 Web 平台、`window.isSecureContext` 且浏览器提供 `navigator.serviceWorker` 时注册 `/sw.js`，scope 为 `/`，更新检查使用 `updateViaCache: 'none'`。Android 平台始终禁用该注册。非安全 HTTP 或不支持 Service Worker 的浏览器继续运行现有阅读器，并在页面内说明离线缓存不可用。

`public/sw.js` 使用 B.1 独立的 `studyhtml-shell-v0.5.3-dev-2` 缓存名，安装时缓存：

- `index.html` 应用外壳。
- `offline.html` 首次离线且外壳缺失时的明确错误页。
- Web App Manifest 与 192/512/maskable PNG 图标。
- `dist/index.html` 引用的 Vite 哈希 JS/CSS 资源。

请求策略：

- 导航请求 network-first；网络失败时依次回退到缓存的 `index.html`、`offline.html`。
- 只有根路径和 `/index.html` 的应用入口导航响应可以替换 Shell 缓存；`/offline.html` 等同源页面不会覆盖应用外壳。
- 内容寻址的哈希 JS/CSS 使用 cache-first；命中时忽略响应 `Vary` 头差异，避免离线重载的 CORS 请求头导致误判未命中。
- manifest、离线页和图标使用 cache-first。
- 不缓存 JSON、用户导入 HTML、blob URL 或 IndexedDB 内容。

激活时只删除名称属于 `studyhtml-shell-` 且不是当前版本的 Cache Storage 条目，不调用 IndexedDB 删除 API。新 worker 进入 waiting 后不会自动 `skipWaiting`；独立缓存名使等待中的 worker 无法覆盖当前 Shell。用户确认后，App 先冲刷延迟设置保存，ReaderPage 令运行时停止接受新笔划并上报最新进度，等待正文/笔记笔划、进度和其余数据库写入完成，再锁定新写入并发送 `SKIP_WAITING`。有活动笔划或任何保存失败则取消准备、解除输入锁并显示错误，不重新载入。已请求激活时由 `controllerchange` 重新载入。

App 将正文未保存/失败写入、设置写入、HTML/JSON 导入、备份/恢复以及其余 Dexie 写入统一纳入更新门控。缓存升级测试确认 documents 与 strokes 在更新前后保持不变。

PWA 仍有两项 Web 正式发布前待办：network-first 导航可能在新资源缓存前写入新版 Shell，以及更新请求标记、多标签页 `controllerchange` 和激活超时恢复需要进一步验证。它们记录在 `docs/known-issues.md` KI-012/KI-013，不作为独立 APK 的阻塞条件；本阶段不开启 B.2 或部署 Netlify。

## Tablet Layout

页面使用 `viewport-fit=cover`，资料库、阅读器、模态框和抽屉读取 `env(safe-area-inset-*)`。粗指针设备为主要按钮、图标、模式、工具、色块、目录项、笔记页下拉框和横屏笔记栏拖拽条提供至少 44 px 的命中区域。竖屏抽屉与遮罩位于固定顶栏之上，点击遮罩关闭。PWA 状态使用文档流中的横向提示，不覆盖正文；阅读器工作区仍占据剩余高度。

自动化平板项目使用 Chromium 的 iPad Pro 11 触控视口，只验证 Web 布局与输入行为，不代表华为 MatePad 真机通过。

## Diagnostics

诊断默认关闭，开始记录后才采样。环境报告包含 CSS/API 能力矩阵、应用版本、源码指纹构建标识、平台、User-Agent、视口和 Service Worker 状态。Web 构建的 `window.StudyHTMLPlatform.webView` 为 `null`；Android 壳在可信页面脚本运行前注入只读 WebView provider/version、Android 系统信息和 APP 构建身份。

外层布局快照记录 `viewportBottomPx` 和带符号的 `readerBottomGapPx`，用于区分阅读器底部未使用空间、视口偏移和溢出。记录器支持有界场景标记：布局与侧栏、滚动、正文手写、独立笔记；多个场景可以留在同一次报告中，只导出一次 JSON。

## Deferred Work

里程碑 C 已实现并验证 Android alpha：自动化检查、签名 APK 校验、干净模拟器离线安装、合成备份恢复、SAF 导出、手写笔迹持久化和同签名覆盖更新均已完成；生命周期与 SAF hardening 提交 `10c32f5` 通过 Vitest 237/237 和 Kotlin 原生测试 23/23。整分支复审修复又覆盖统一原生传输生命周期、选择器异常清理、增量 SHA-256、有界 UTF-8 导出和 Android 备份去重，验证达到 Vitest 245/245、Kotlin 25/25。最终签名模拟器 QA 在 `991bf0c` 恢复 17 项且 0 冲突，导出 2 条笔迹且 ID 稳定，Home 后 434 ms 进入 `STOPPED`，强制停止冷启动后笔迹仍可见。ChatGPT 独立源码/APK 审查已返回有条件通过。2026-12-10 的里程碑 D MatePad 验收完成 17 项中的 16 项，用户接受初始加载及正文书写偶发轻微卡顿，整体有条件通过个人日常试用；这不等于公开稳定版发布验收。

已验收 APK 源码提交为 `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`，构建标识为 `d2b6a99-43da4d445027`；用户已验证的 `0.6.1-alpha` 源码为 `9fadf2a20398137c423a538864e8f8d36811b55b`。后续文档归档提交与构建提交明确区分，不修改历史 APK、签名、sidecar 或审查包。当前执行用户明确授权的 `0.7.0-alpha` 动态路由 MVP，实现和自动化回归完成后停止，等待 ChatGPT 独立审查与用户 MatePad 验收。未验证事项包括真实医学教材侧协议改造、MatePad 覆盖安装与长期使用、picker/parse 专项与极限大文件、生命周期失败确认及五秒兜底风险，以及 Web/PWA 缓存隔离与更新时序。PDF、多资源 ZIP 教材导入、便携式 HTML/ZIP 导出、云同步和 HarmonyOS NEXT 原生实现仍不在当前授权范围。PWA 的 HTTPS 部署契约见 `docs/deployment.md`，Android 构建与验收见 `docs/android-build.md`、`docs/android-acceptance.md`。
