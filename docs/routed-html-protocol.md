# StudyHTML 动态路由教材协议 v1

更新日期：2026-12-13

## 1. 范围

本协议用于在 StudyHTML 的沙箱 iframe 中阅读按需渲染章节的交互式 HTML 教材。第一版采用显式声明，不推断任意 JavaScript SPA，不要求所有章节同时存在于 DOM。

支持形态：

- 教材保留一个稳定、唯一的正文根容器。
- 路由导航只替换根容器内部内容，不销毁或移动根容器。
- 每个目录项对应一个稳定路由。
- 章节、学习单元和正文锚点使用稳定 ID。
- 教材自身目录和 StudyHTML 原生目录都通过同一受控导航流程。

暂不支持 Shadow DOM、复杂嵌套滚动容器、根容器销毁、浏览器前进后退同步和任意 SPA 自动适配。

## 2. 惰性路由清单

教材必须在静态 HTML 中内嵌以下脚本节点：

```html
<script id="studyhtml-route-manifest" type="application/json">
{
  "version": 1,
  "initialRouteId": "chapter-1",
  "rootSelector": "#main-content",
  "items": [
    {
      "id": "unit-chapter-1",
      "routeId": "chapter-1",
      "title": "第一章",
      "level": 1,
      "targetId": "chapter-1-content"
    }
  ]
}
</script>
```

字段约束：

- `version` 必须为 `1`。
- `initialRouteId` 必须精确匹配一个 `items[].routeId`。
- `rootSelector` 必须是 trim 后 1 到 200 个字符的 CSS 选择器，且在导入时唯一匹配一个元素；第一版推荐 `#id`。
- `items` 至少一项，最多 500 项。
- `id` 是全局唯一学习单元 ID，用于目录、笔记页、复习和进度关联。
- `routeId` 是全局唯一、稳定的路由 ID，也是正文笔划的路由归属。
- `title` 是非空目录标题。
- `level` 是 1 到 6 的整数。
- `targetId` 是可选的稳定正文锚点 ID；提供时必须在对应路由渲染后存在于正文根容器内，并作为该路由唯一可书写区域。未提供时仍可阅读和记录进度，但正文书写关闭。
- `id`、`routeId`、`targetId` 使用字母、数字、点、下划线、冒号或连字符，最长 128 字符，且必须以字母或数字开头。

导入阶段只解析静态 JSON 并验证结构，不执行教材脚本。声明了清单但 JSON、版本、ID、初始路由或根容器无效时，导入必须明确失败，不得静默回退到普通阅读模式。

## 3. 教材侧接口

交互模式下，runtime 在 iframe 内提供：

```typescript
interface StudyHTMLRouterAdapter {
  navigate(
    routeId: string,
    options: {
      signal: AbortSignal;
      requestId: string;
      anchorId?: string;
      targetId?: string;
    },
  ): void | Promise<void>;
  getCurrentRouteId(): string;
}

window.StudyHTMLRouter.register(adapter: StudyHTMLRouterAdapter): void;
window.StudyHTMLRuntime.requestRouteNavigation(routeId: string, targetId?: string): void;
window.StudyHTMLRuntime.reportRouteReady(routeId: string, requestId: string): void;
```

要求：

- `register` 每次文档生命周期只能成功调用一次。
- `navigate` 完成目标正文渲染后，必须调用 `reportRouteReady(routeId, requestId)`。
- `navigate` 应观察 `signal`；新导航开始时旧导航会被取消。
- `getCurrentRouteId()` 必须返回当前实际已渲染的路由。
- 教材自身目录不得直接替换正文，而应调用 `requestRouteNavigation()`。
- 同路由内的整章重新渲染、筛选或模式切换也应调用 `requestRouteNavigation(currentRouteId)`，以触发输入隔离、保存冲刷和布局恢复。
- 临时工具、搜索结果或考试状态若没有稳定正文锚点，不应提供正文批注；教材仍需通过正式协议报告状态。

脚本可能早于 runtime 执行。教材可先监听一次性事件，再注册：

```html
<script>
  function bootRoutedTextbook() {
    if (!window.StudyHTMLRouter || !window.StudyHTMLRuntime) return;
    window.StudyHTMLRouter.register({
      navigate: function (routeId, options) {
        renderRoute(routeId);
        window.StudyHTMLRuntime.reportRouteReady(routeId, options.requestId);
      },
      getCurrentRouteId: function () {
        return currentRouteId;
      },
    });
  }

  if (window.StudyHTMLRouter && window.StudyHTMLRuntime) bootRoutedTextbook();
  else window.addEventListener('studyhtml:runtime-ready', bootRoutedTextbook, { once: true });
</script>
```

## 4. 消息协议

消息继续使用现有 `v: 1`、`sessionId`、`type`、`payload` 外壳和 MessageChannel 校验。新增消息如下。

### 4.1 `ROUTER_READY`

runtime 通知父页面教材适配器已注册。

```json
{ "version": 1 }
```

它不表示初始路由已经渲染。父页面仍须发送 `ROUTE_NAVIGATE`。

### 4.2 `ROUTE_CHANGE_REQUESTED`

教材自身目录请求切换，由 runtime 发给父页面。

```json
{
  "requestId": "internal-1",
  "routeId": "chapter-2",
  "anchorId": "unit-chapter-2",
  "targetId": "chapter-2-content"
}
```

`requestId` 由 runtime 生成。父页面完成输入隔离和保存冲刷后，使用相同 `requestId` 发送 `ROUTE_NAVIGATE`。

### 4.3 `ROUTE_NAVIGATE`

父页面请求 runtime 执行导航。

```json
{
  "requestId": "route-1",
  "epoch": 1,
  "source": "parent",
  "routeId": "chapter-2",
  "anchorId": "unit-chapter-2",
  "targetId": "chapter-2-content"
}
```

- `requestId` 是非空稳定字符串，最长 128 字符。
- `epoch` 是正整数，每次新导航递增。
- `anchorId` 是全局学习单元 ID。
- `targetId` 是可选 DOM 锚点 ID。
- `source` 必填，取 `parent` 或 `textbook`。原生目录和初始导航使用 `parent`；教材自身目录回执使用 `textbook`。新的 `parent` 请求可取代待处理的 `textbook` 请求，过期的 `textbook` 回执必须拒绝。

### 4.4 `ROUTE_READY`

runtime 确认目标路由已实际渲染并通过根容器、路由 ID 和锚点检查。

```json
{
  "requestId": "route-1",
  "epoch": 1,
  "routeId": "chapter-2",
  "anchorId": "unit-chapter-2"
}
```

只有匹配当前 `requestId` 和 `epoch` 的回执才会被接受。

### 4.5 `ROUTE_ERROR`

注册、导航、验证或超时失败。

```json
{
  "requestId": "route-1",
  "epoch": 1,
  "routeId": "chapter-2",
  "message": "路由未在超时时间内就绪"
}
```

注册失败时 `requestId`、`epoch`、`routeId` 可省略。消息不得包含教材正文或私有内容。

### 4.6 `PROGRESS` 扩展

动态路由模式额外携带：

```json
{
  "anchorId": "unit-chapter-2",
  "routeId": "chapter-2",
  "epoch": 1,
  "scrollY": 240,
  "ratio": 0.2,
  "offset": 0
}
```

父页面忽略路由或纪元不匹配的迟到进度。连续文档继续使用原有字段。

## 5. 受控导航时序

1. 父页面收到 `READY`，只认为 runtime 外壳就绪。
2. 动态教材注册后，runtime 发送 `ROUTER_READY`。
3. 父页面优先显式打开时指定的目录深链，其次使用最后保存的路由，最后使用 `initialRouteId`。
4. 父页面递增 `epoch`，发送 `ROUTE_NAVIGATE`。
5. runtime 取消旧导航和活动手写输入，调用教材 `navigate()`。
6. 教材渲染目标正文并调用 `reportRouteReady()`。
7. runtime 校验当前路由、稳定根容器和目标锚点，重接批注层与布局观察器，清除目录偏移缓存。
8. runtime 发送 `ROUTE_READY`。
9. 父页面加载当前路由笔迹、恢复目录高亮和笔记页，再恢复阅读位置与书写。

教材自身目录从第 4 步之前插入 `ROUTE_CHANGE_REQUESTED`，其余步骤相同。快速重复切换采用最新请求优先；旧请求通过 `AbortSignal` 取消，迟到回执按 `requestId` 和 `epoch` 丢弃。

导航超时统一为 10 秒。超时、失败或无法确认实际路由时，父页面保持正文写入关闭并显示错误，不恢复旧路由笔迹，也不猜测当前路由。

## 6. 批注与进度规则

- 正文 `Stroke` 增加可选 `routeId`；动态模式创建笔划时固定，异步保存不得重新推断。
- 动态正文笔迹必须使用 `body-anchor-relative-v2`，首点必须有非空稳定锚点。
- 缺失、隐藏或位于声明 `targetId` 区域之外的锚点失败关闭，不回退到正文固定坐标。
- 按钮、链接、表单控件、可编辑区域及教材标记的 `data-studyhtml-no-annotation` 区域不能成为正文批注锚点。
- 加载、橡皮擦、清空、撤销、重做和删除只作用于当前路由。
- 切换路由重置 runtime 正文撤销历史；第一版不保留跨路由撤销历史。
- 旧的无路由正文笔迹原样保留，不显示、不擦除、不迁移、不猜测归属。
- `ReadingProgress` 增加可选 `routeId`，只保存最后访问路由和该路由内位置。
- 独立笔记继续使用全局学习单元 ID 生成稳定笔记页 ID。

## 7. 安全模式

安全阅读模式会移除教材脚本，因此不会注册路由器。目录仍可展示，但动态导航和正文书写不可用，并显示明确提示。独立笔记不受影响。

动态协议不提供父页面 DOM、原生桥、数据库、文件或网络访问能力，也不改变 iframe sandbox、CSP、session/nonce 和消息大小限制。

