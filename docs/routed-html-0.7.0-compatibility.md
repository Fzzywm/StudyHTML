# StudyHTML 0.7.0-alpha 兼容性说明

更新日期：2026-12-13

## 数据模型

- Dexie 仍为版本 4，九张表不变，没有新增表或索引。
- `Stroke.routeId` 和 `ReadingProgress.routeId` 为可选扩展。
- routed 正文笔迹强制带有合法 `routeId`、`body-anchor-relative-v2` 坐标和稳定且一致的锚点。
- 非 routed 文档和独立笔记不能携带 `routeId`。
- 存储层按 `expectedRouteId` 校验正文删除，跨路由目标整批拒绝。

## 备份格式

0.7.0-alpha 导出 `studyhtml-backup` 版本 2。版本 2 保留并严格校验 `routeId`；新版本继续读取旧版版本 1 备份。

版本 1 备份如果包含 routed 适配器或路由字段，会被明确拒绝，避免把新数据静默截断成旧格式。0.6.1-alpha 及更早版本只支持版本 1，因此会明确拒绝版本 2 备份，不会静默丢失路由信息。

这表示“新版兼容旧备份”，不表示“新版备份可安全降级到旧版”。需要回到旧版时，应先使用旧版支持的数据，或保留 0.7.0-alpha 备份并在旧版中手动重建路由归属；StudyHTML 不会自动猜测或迁移归属。

## 既有学习数据

- 原有 Standard、Generic、Legacy 文档仍按持久化适配器和信任模式打开，不自动升级为 routed。
- 原文档、revision、anchors、strokes、notePages、textNotes、studyStates、readingProgress 和 settings 的既有语义不变。
- routed revision 中已经存在但没有 `routeId` 的旧正文笔迹可随备份原样保留，但不会显示、擦除或自动归属到任何路由。
- 新 routed revision 不复制旧 revision 的正文笔迹。
- 独立笔记继续使用全局学习单元 ID 和既有 `notePageId` 机制。

## Android 更新

- 包名保持 `com.studyhtml.app`。
- 版本名升级为 `0.7.0-alpha`，version code 为 `3`。
- 长期签名证书保持不变，可覆盖安装。
- 不申请 INTERNET 权限，不改变 sandbox、CSP、Android 原生桥或安全阅读模式。

## 已知限制

- 第一版只支持声明的稳定根容器和容器内部路由替换。
- 不支持 Shadow DOM、根容器销毁或移动、复杂嵌套滚动区域、浏览器前进后退同步和任意 SPA 自动推断。
- 只记住最后访问路由及该路由的一次阅读位置，不为每个路由保存历史滚动位置。
- 不保留跨路由撤销/重做历史。
- 当前路由超过 5000 条正文笔迹时拒绝整批清空，避免超过 runtime 消息容量。
- 安全模式不执行教材路由脚本，动态导航和正文书写不可用。
- 自动化浏览器测试不等同于 MatePad 真机验收，实际性能不作预先承诺。
