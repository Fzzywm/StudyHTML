# StudyHTML Document Specification v4.0

## Status

本规格定义当前 `0.5.3-dev` 支持的 HTML 输入、适配器、隔离运行、资料库、笔记核心、复习状态、备份恢复、教材版本管理以及 PWA 离线外壳范围。它是 StudyHTML 当前兼容性基线，不表示 PDF、ZIP 教材或便携式导出格式已经实现。

## Normative Terms

- **MUST**：满足才能声明兼容。
- **SHOULD**：推荐做法，允许有明确兼容性回退。
- **MAY**：可选能力。

## Document Identity

每份导入资料 MUST 具有独立的 `documentId`。每次内容变化 MUST 创建新的 `revisionId`，并保留原始 HTML 和 SHA-256 内容哈希。所有笔划、笔记、学习状态和阅读进度 MUST 绑定到 `documentId` 与 `revisionId`。

同一文档的多个 revision MAY 并存。日常写入 MUST 只允许当前 revision；切换当前版本 MUST NOT 复制、覆盖或删除其他版本的批注和学习数据。

## Supported Input

第一阶段优先支持自包含 HTML：

- UTF-8 编码的 `.html` 或 `.htm` 文件。
- 内联 CSS、JavaScript、SVG、Canvas 和 data URL 资源。
- 单文件上限为 50 MB。
- 不依赖外部脚本、样式、图片、字体或网络 API。

依赖外部或相对路径资源的文档 MAY 被导入，但阅读器 MUST 阻止这些资源加载，并 MUST 明确提示文档不是完全离线自包含。

## Adapter Detection

### StandardAdapter

满足以下条件时识别为 standard：

- 存在 `[data-study-root]`。
- 目录 SHOULD 使用 `data-study-chapter` 或 `data-study-block`。
- 交互演示 SHOULD 使用 `data-demo`。

这些属性是提示，不是运行前提。缺少目录属性时仍回退到标题识别。
目录文本 MUST 优先读取 `data-study-label` 或章节内标题，不得默认把整段章节正文写入目录。适配器 MUST 为目录和正文锚点生成确定性 ID。

### GenericHTMLAdapter

没有 standard 或 legacy 标记的普通 HTML 使用 generic：

- 目录识别 `h1` 至 `h6`。
- 正文保持原样。
- 根容器 MUST 按 `main`、`article`、`.page`、`body` 的显式优先级选择，不能依赖逗号选择器的文档顺序。
- 缺少语义根且标题不足或直接子节点过多时，MUST 使用 `body-region-fixed-v1` 固定布局区域批注回退，并显示兼容性限制。

所有适配器 MUST 在生成目录、正文锚点和笔记页身份前规范化重复源 ID，保证引用稳定且唯一。
运行时 MUST 识别 `aria-controls`、`hidden` 与 `details` 对应的折叠容器，避免把折叠内容中的公式或块元素回退锚定到仍可见的外层 `section`。折叠区外的块元素 MUST 优先锚定到折叠区外的最近稳定容器；旧版外层锚点笔划在展开后 MUST 保持原始像素 Y 偏移，不得随外层高度归一化而拉伸。

### LegacyNotebookAdapter

满足以下任一条件时识别为 legacy：

- 存在 `.kp[id] > .kp-b`。
- 存在 `#notebook-enhancement-script`。

阅读器 MUST 在副本中移除旧版笔记本脚本、样式、工具栏和批注层，避免重复初始化。课程自身脚本 MUST 保留。

目录 MUST 识别 `h1`、`h2.ch` 和 `.kp[id]` 知识点卡片。`.kp[id]` 的目录文本 SHOULD 优先取自 `.kpt`，避免把整段正文写入目录。

根容器 MUST 按 `main .page`、`main`、`article`、`body` 的显式优先级选择。

## Trust Modes

### Safe Mode

陌生来源文档 MUST 默认使用安全模式：

- 移除脚本、事件处理器、iframe/frame、object/embed、base、meta refresh 和外部样式表。
- 移除 `javascript:` 等危险 URL。
- 移除非页内片段的 `a[href]` 与 `area[href]`，防止普通外部或相对链接导航。
- 仅允许带当前 nonce 的阅读器运行时脚本执行。

安全模式不保证 Canvas 动画、交互演示或公式脚本可用。

### Interactive Mode

用户 MUST 明确选择交互模式。交互模式：

- 保留原文课程脚本。
- 仍运行在不透明来源 sandbox iframe 中。
- 仍受 CSP 限制，不能访问阅读器数据库或发起网络请求。

每个 revision MUST 保存自己的信任模式。切换 revision 时 MUST 恢复该版本的信任模式，不得沿用其他版本的交互权限。

## Runtime Contract

父子窗口协议版本为 `1`。每条消息包含：

```ts
{
  v: 1,
  sessionId: string,
  type: ProtocolType,
  payload?: unknown
}
```

初始化消息额外包含 `nonce` 和转移的 `MessagePort`。接收端 MUST 校验来源、会话、nonce、操作类型和 payload。文档运行环境 MUST NOT 接收数据库句柄或跨文档数据。

`SET_ERASER_SIZE` payload MUST 包含 `8–80` 范围内的有限数值 `size`。

`REQUEST_PROGRESS` MUST 无 payload。运行时收到后立即上报当前阅读位置，父级在返回资料库或切换文档前等待该响应和待写存储操作完成。

页面隐藏和 `pagehide` 时父级 MUST 主动请求并冲刷最新进度。运行时初始化完成后 MUST NOT 主动上报初始 0，以免快速切换文档时覆盖已保存进度。

阅读模式 MUST NOT 预先创建正文手写覆盖层；书写或智能模式 MUST 按需创建。刷新恢复 MUST 只为已保存笔迹引用的运行时锚点补回确定性 ID，并继续兼容旧运行时与顺序锚点格式。

进度比例变化 MUST 直接更新进度显示，同一锚点内 MUST NOT 触发阅读器整体重渲染。目录偏移缓存 MUST 在正文高度、窗口尺寸、MathJax 或字体变化后失效，普通滚动 MUST 复用缓存。

大型内联 MathJax 脚本 MAY 在交互模式副本中惰性化，但 MUST 在 `READY` 后按原顺序激活，且不得改变安全模式移除脚本的结果。预处理模板缓存 MUST 有界、仅驻留内存，并且每次打开 MUST 生成新的会话与 nonce。

`STROKES_COMMIT` 与 `STROKES_DELETE` MUST 用于批量笔划变更，并限制单批数量。`SYNC_STROKES` MUST 携带完整当前笔划集合、受影响的 ID 和可选的 `historyRollback` 命令上下文，用于只回滚失败命令且保留无关历史。`historyRollback` MUST 包含稳定的 `commandId`、`historyInstanceId` 和原历史栈；写入成功后 MUST 释放该命令的在途回滚引用。协议和存储层 MUST 校验 surface 与 coordinateSpace 的组合，禁止正文笔迹使用笔记坐标，也禁止笔记笔迹使用正文坐标。

## Legacy Embedded State

旧版导出 MAY 在 `#embedded-notebook-state` 中放入 JSON：

```json
{
  "version": 1,
  "updatedAt": "2026-12-06T00:00:00.000Z",
  "activeKpId": "k1",
  "progress": { "kpId": "k1", "scrollY": 0, "ratio": 0, "offset": 0 },
  "settings": {
    "mode": "write",
    "notesWidth": 360,
    "showToc": true,
    "showNotes": true,
    "touchDraw": false,
    "tool": "pen",
    "color": "#b03a2e",
    "size": 3,
    "eraserSize": 32
  },
  "learning": {
    "k1": { "mastery": "learning", "favorite": false, "review": true }
  },
  "strokes": [
    {
      "id": "old-stroke",
      "kpId": "k1",
      "target": "body",
      "tool": "pen",
      "color": "#b03a2e",
      "size": 3,
      "opacity": 1,
      "points": [{ "x": 0.2, "y": 0.3, "pressure": 0.5, "anchor": "a0" }]
    }
  ],
  "filter": "all"
}
```

迁移规则：

- 笔划 MUST 绑定到当前 `documentId` 和 `revisionId`，ID MUST 使用 `<documentId>:legacy:<legacyId>` 命名空间。
- 旧版正文笔划保留 `legacy-anchor-normalized-v1` 坐标空间。
- 旧版笔记页归一化坐标转换为 `980 × 1400` 固定逻辑画布。
- 旧版笔记笔划 SHOULD 通过 `notePageId` 迁移到对应知识点笔记页；无法匹配时保留在通用页。
- 无法匹配知识点的笔划 MUST 标记 `unmatched` 并保留，不得静默丢弃。
- 学习状态转换为 `legacy:<kpId>` 锚点记录，并在后续更新时与普通锚点 ID 视为同一知识点。

## Standalone Legacy JSON

旧版单独导出的 JSON 仅支持版本 1。用户 MUST 先导入对应 legacy HTML，再显式选择目标文档。导入前 MUST 校验：

- JSON 结构和所有笔迹采样点有效。
- 目标文档适配器为 legacy。
- JSON 至少包含一个身份知识点。
- 笔迹、学习状态、进度和 activeKpId 引用的全部知识点都存在于目标文档。

导入 MUST 使用 JSON 哈希和目标 `documentId` 对笔迹和学习状态 ID 命名空间化，禁止跨文档写入。重复检测、ID 冲突检查、笔记页补齐、笔迹/学习状态/进度写入和 `settings` 导入标记 MUST 在同一个事务中完成。学习状态 MUST 按知识点语义键合并到已有状态，不得因内嵌状态或多份 JSON 产生重复记录。重复导入 MUST 被拒绝，已有阅读进度 MUST NOT 被覆盖。校验失败或事务失败时 MUST NOT 留下部分数据。

## Review State

`studyStates` MUST 每个知识点最多保留一条语义状态。语义键为 `[documentId, revisionId, anchorId]`，其中 `legacy:<anchorId>` 与 `<anchorId>` 等价。

复习状态字段：

- `mastery`: `unknown`、`learning` 或 `mastered`。
- `review`: 是否启用复习。
- `dueAt`: 下次复习时间。
- `lastReviewedAt`: 上次复习时间。
- `reviewCount`: 复习次数。

状态流转：

- “需复习” MUST 设置 `mastery: learning`、`review: true`、`dueAt` 为当前时间，并增加复习次数。
- “已掌握” MUST 设置 `mastery: mastered`、`review: true`，并按 1、3、7、14、30、60 天递增安排到期时间，之后保持 60 天。
- `review: false` 的状态 MUST NOT 进入待复习队列。
- `mastery: learning` 或缺少有效 `dueAt` 的已启用复习状态 MUST 视为待复习。

资料库 MUST 只汇总当前 revision 的学习状态。资料级显式收藏/待复习覆盖 MUST 继续优先于知识点汇总。

## JSON Backup Format

StudyHTML 本地备份格式 MUST 为：

```json
{
  "format": "studyhtml-backup",
  "version": 1,
  "appVersion": "0.5.3-dev",
  "databaseVersion": 4,
  "exportedAt": "2026-12-07T00:00:00.000Z",
  "data": {
    "documents": [],
    "revisions": [],
    "anchors": [],
    "strokes": [],
    "notePages": [],
    "textNotes": [],
    "studyStates": [],
    "readingProgress": [],
    "settings": []
  }
}
```

备份导出与恢复 MUST 限制为 100 MB。导出 MUST 使用单个只读事务读取九表，保证一致快照。

恢复前 MUST 严格校验：

- JSON、格式标识、备份版本、应用版本、数据库版本和时间字段。
- 数据库版本不得高于当前应用支持的版本。
- 所有记录形状、枚举、有限数值、时间和 ID 唯一性。
- 文档当前 revision 存在且属于同一文档。
- anchors、strokes、notePages、textNotes、studyStates 和 readingProgress 引用的文档与 revision 有效。
- 笔记笔划引用的笔记页不得跨文档或跨版本。
- 同一文档和 revision 最多一条阅读进度。
- 同一知识点最多一条学习状态。

学习状态合并 MUST 优先采用最新 `updatedAt` 的掌握度和收藏/复习标志，避免旧状态覆盖最新复习动作；时间戳相同时 SHOULD 保守合并。显式覆盖 MUST 优先于普通汇总值。

恢复 MUST 在单个读写事务中完成，并提供两种冲突策略：

- 保留本地数据：只新增缺失记录，跳过冲突项。
- 使用备份数据：覆盖冲突项，但仍保留未匹配的本地记录。

阅读进度 MUST 按 `[documentId, revisionId]` 处理语义冲突。备份进度 ID 与无关本地进度冲突时，MUST 重映射 ID 而非覆盖本地行。学习状态 MUST 按知识点语义键合并。校验失败或事务失败 MUST 整体回滚，不得留下部分数据。

## Revision Management

每个 revision MUST 保存：

- 原始 HTML、SHA-256、创建时间。
- 源文件名和大小。
- `RevisionRuntimeMetadata`：适配器、批注模式、兼容性说明、信任级别、外部资源和统计。
- `notePageScopedIds`：非初始 revision 使用包含 revision ID 的笔记页命名空间。

导入新版本 MUST：

- 创建独立 revision、anchors 和 notePages。
- 立即可设为当前版本。
- 保留所有旧版本数据，不复制或覆盖旧笔迹。

切换版本 MUST 恢复文档文件名、大小、哈希、适配器、批注模式、兼容性说明、信任级别、外部资源和统计。删除版本 MUST：

- 只允许删除非当前版本。
- 在 UI 上明确确认。
- 在事务中删除该版本的 anchors、strokes、notePages、textNotes、studyStates、readingProgress 和相关设置。
- 不得影响当前版本或其他版本。

## Database Migration

当前 Dexie 版本为 4。版本 2 升级到版本 3 时 MUST 保留 documents、revisions、anchors、strokes、notePages、textNotes、studyStates、readingProgress 和 settings。版本 3 升级到版本 4 时 MUST：

- 保留全部九张表及未匹配数据。
- 将 `readingProgress` 索引扩展为支持 `[documentId+revisionId]`。
- 为 revision 补齐文件名、大小、运行时元数据和笔记页命名空间标记。
- 合并重复学习状态，保留掌握度、显式覆盖、到期时间、上次复习时间、复习次数和更新时间。

迁移 MUST NOT 丢弃无法匹配的旧数据。新增约束通过迁移、事务和校验实现，不得为了升级而重建或清空已有资料。

## Stroke Records

当前笔划记录 MUST 包含：

- `id`、`documentId`、`revisionId`
- `surface`: `body` 或 `note`
- `notePageId`: 笔记笔划所属页面；正文笔划可省略
- `tool`: `pen` 或 `highlighter`
- `color`、`size`、`opacity`
- `coordinateSpace`
- `points`
- `createdAt`、`updatedAt`

每个点 MUST 包含有限数值 `x`、`y`、`pressure`。正文点 MAY 包含 `anchor`、`anchorY`、`anchorX` 与 `anchorOffsetY`。`body-anchor-relative-v2` 的新点使用 `anchorX` 与 `anchorOffsetY` 表达锚点内相对位置；旧坐标空间继续按原规则渲染。

## Persistence And Note Page Invariants

- 笔划保存和删除 MUST 在事务内验证文档存在、revision 是当前版本，以及 surface 与坐标空间匹配。
- 笔记笔划 MUST 携带属于同一文档和 revision 的 `notePageId`；正文笔划 MUST NOT 绑定笔记页。
- 批量保存或删除失败 MUST 回滚整个事务，阅读器 MUST 只回滚受影响的 ID，不得隐藏其他并发成功写入。
- 历史回滚 MUST 只撤销失败命令，保留先前的 add/remove 命令以及无关撤销/重做记录。
- 手动笔记页选择 MUST 按文档和 revision 保存；刷新恢复时 MUST 重新验证页面所有权。
- 目录未匹配的笔记页和缺少页面记录的笔迹 MUST 保留，不得静默删除。
- 写入失败 MUST 显示失败状态，并在存在未解决失败时阻止携带未保存状态的导航。

## Export Boundary

当前实现本地 JSON 数据备份与恢复，但不实现便携式 HTML、`studyhtml` ZIP、PDF 或多资源 ZIP 教材导入导出。未来导出 MUST 基于保存的原始 revision 和统一运行时重新构建，不得复制运行时 DOM。

## PWA And Offline Boundary

Web App Manifest MUST 声明应用名称、`start_url`、根 scope、`standalone` 显示模式、主题色以及 192/512/maskable 图标。Service Worker MUST 只在 HTTPS 或 localhost 安全上下文注册。

离线缓存 MUST 仅包含：

- 应用外壳 `index.html`。
- 外壳缺失时使用的 `offline.html`。
- Web App Manifest、图标和带内容哈希的静态 JS/CSS。

Service Worker MUST NOT 缓存用户导入的 HTML、备份 JSON、blob URL 或 IndexedDB 内容。导航请求 MUST 使用 network-first，并在离线时回退到已缓存外壳；哈希静态资源 MUST 使用 cache-first。首次离线且外壳未缓存时 MUST 显示明确错误，不得展示空白页。

新 worker 进入 waiting 状态后 MUST NOT 自动刷新页面。存在未解决的正文、设置、导入、备份/恢复或数据库写入时，更新操作 MUST 保持禁用；用户确认后才 MUST 发送 `SKIP_WAITING`。缓存激活和旧缓存清理 MUST NOT 删除 IndexedDB 资料。

局域网 HTTP 下 Service Worker 不可用时，现有 HTML 导入、SHA-256 回退、阅读和本地保存 MUST 继续工作。PWA 状态提示 MUST 位于文档流中，不得遮挡平板正文阅读区域。
