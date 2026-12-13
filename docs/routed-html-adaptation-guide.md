# 动态路由教材适配指南

更新日期：2026-12-13

## 1. 适用范围

本指南用于把已有 JavaScript 动态路由教材接入 StudyHTML 0.7.0-alpha。教材继续按需渲染章节，不需要转换成连续长文档，也不需要把所有章节正文同时放进 DOM。

完整协议见 [动态路由教材协议](routed-html-protocol.md)。最小可运行示例见 `tests/fixtures/routed.html`。

## 2. 必备改造

1. 保留一个稳定、唯一的正文根容器，例如 `<main id="main-content">`。路由切换只替换该容器内部的内容。
2. 在静态 HTML 中内嵌 `#studyhtml-route-manifest` JSON 清单。清单在导入时静态解析，不执行教材脚本。
3. 为每个目录项提供全局唯一学习单元 `id`、稳定 `routeId`、标题、层级和稳定正文 `targetId`。
4. 教材脚本注册 `window.StudyHTMLRouter.register()`，实现 `navigate()` 和 `getCurrentRouteId()`。
5. 教材自身目录统一调用 `window.StudyHTMLRuntime.requestRouteNavigation()`，不要直接替换正文。
6. `navigate()` 完成渲染后调用 `window.StudyHTMLRuntime.reportRouteReady(routeId, requestId)`。
7. 同路由整章重渲染、筛选或模式切换也调用 `requestRouteNavigation(currentRouteId)`。

## 3. 最小清单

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

`rootSelector` trim 后不得超过 200 字符。`id`、`routeId`、`targetId` 必须稳定且全局唯一，推荐只使用字母、数字、点、下划线、冒号和连字符。

## 4. 教材侧实现

```html
<script>
  function bootRoutedTextbook() {
    if (!window.StudyHTMLRouter || !window.StudyHTMLRuntime) return;
    window.StudyHTMLRouter.register({
      navigate: function (routeId, options) {
        if (options.signal.aborted) return;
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

教材自身目录按钮：

```html
<button type="button" onclick="StudyHTMLRuntime.requestRouteNavigation('chapter-2', 'chapter-2-content')">
  第二章
</button>
```

`navigate()` 必须观察 `options.signal`。新导航会取消旧导航，迟到回执不会生效。

## 5. 稳定锚点规则

- `targetId` 指向当前路由的正文区域，必须位于稳定根容器内，渲染后保持可见。
- 正文段落、公式块、题目块等应使用稳定 ID，避免使用运行时序号或随机 ID。
- 按钮、链接、表单控件、可编辑区域和临时工具不得作为批注锚点。
- 没有 `targetId` 的路由仍可阅读和保存进度，但 StudyHTML 会关闭该路由正文书写。
- 搜索结果、考试状态等临时视图若没有稳定锚点，应保留为阅读状态，不强行启用正文批注。

## 6. 自检清单

- [ ] 导入时目录包含全部章节，即使章节正文尚未渲染。
- [ ] 初始路由在交互模式下自动就绪。
- [ ] StudyHTML 目录和教材自身目录能双向同步。
- [ ] 快速连续切换不会显示错误章节的笔画。
- [ ] 同路由重渲染后笔画仍回到稳定锚点。
- [ ] 重启后恢复最后路由和该路由阅读位置。
- [ ] 独立笔记按学习单元 ID 分页，不串页。
- [ ] 安全模式不执行路由脚本，并显示动态导航与正文书写限制。
- [ ] 不访问父页面 DOM、IndexedDB、文件系统或 Android 原生桥。

## 7. 不建议的做法

- 不要用正文文本、数组下标或随机值生成 `routeId`。
- 不要在路由切换时销毁或移动稳定根容器。
- 不要直接调用 `history.pushState` 后假定 StudyHTML 已同步目录。
- 不要把 Shadow DOM、复杂嵌套滚动或根容器替换纳入第一版。
- 不要为通过适配而删除教材原有交互、题库或考试逻辑。
