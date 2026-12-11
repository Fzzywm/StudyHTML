# Huawei MatePad Acceptance Checklist

## Milestone D Android Acceptance (2026-12-10)

The Android APK completed a separate 17-item physical acceptance pass on Huawei MatePad / HarmonyOS 4.2.0 / Huawei Stylus. The result is a conditional pass for personal daily trial, not public stable-release approval.

| Category | Result |
| --- | --- |
| Installation and offline | 3/3 |
| Textbook and handwriting | 5/6 |
| Data safety | 5/5 |
| Diagnostics | 3/3 |

- Completed: 16/17 items.
- Accepted limitation: occasional slight lag during initial loading and body handwriting.
- Verified: first offline launch, medical import, seven interactions, formulas, sidebar layout, independent notes, rotation, stroke persistence, force-stop recovery, JSON import/export, and PWA-backup migration.
- Accepted APK source: `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; build identity `d2b6a99-43da4d445027`.
- ChatGPT's independent milestone-C source/APK review returned a conditional pass, and ChatGPT reviewed the milestone-D diagnostic report.

The older Web/PWA and emulator checklists below are retained as historical evidence. Their unchecked items are not the milestone-D 17-item checklist and must not be interpreted as failures of the accepted Android trial. See `docs/android-acceptance.md` for the diagnostic summary and remaining unverified items.

## Device Information

- Device model: ________________________________
- HarmonyOS version: _________4.2.0___________
- Browser and version: _________夸克浏览器__________
- M-Pencil generation: __________星闪手写笔第三代__________
- Tester and date: _________我自己；12.7___________

## Deployment

- [ 1] 通过 HTTPS 打开已部署的 StudyHTML。
- [ 1] 地址栏无证书错误。
- [1 ] 页面资源全部从部署站点加载。
- [ ] 资料库页眉显示预期候选版本号 `0.5.3-dev`，确认不是旧缓存。
- [ 0] 记录浏览器版本和屏幕分辨率。

## v0.5.3 回归复测记录

以下状态来自用户在当前阶段任务书中提供的真机结果。未勾选项目表示未通过或待验证，不统一视为失败；已勾选项目是后续修复不得破坏的能力。

### 基础阅读

- [x] 导入原始医学成像教材。
- [x] 七个交互演示正常。
- [x] 断网后公式正常显示。
- [ ] 横竖屏切换与双侧栏收起。

### 手写体验

- [ ] 连续手写十分钟的流畅度。
- [ ] 快速连续书写公式和中文小字。
- [ ] 手掌防误触。
- [ ] 手写笔与手指滚动互不干扰。
- [ ] 连续擦除大量笔迹。
- [x] 横竖屏切换后笔迹位置。

### 数据可靠性

- [x] 书写后返回资料库再重新打开。
- [x] 关闭浏览器后重新打开。
- [x] 强制退出后已保存笔迹恢复。
- [x] JSON 备份及另一环境恢复。
- [ ] 新旧教材版本间的笔迹继承；本阶段冻结，不作为 `0.5.3` 回归修复范围。

### PWA 与离线

- [x] 添加至平板桌面。
- [x] 独立窗口启动。
- [x] 飞行模式下冷启动。
- [x] 断网导入新的自包含 HTML。
- [x] 软件升级后保留原资料与笔记。

### 诊断复测

- [ ] 部署 `0.5.3-dev` 后从资料库开始记录，导入医学教材并复现双侧栏收起问题。
- [ ] 旋转屏幕、切换侧栏、连续书写和擦除后停止记录并导出 JSON。
- [ ] 核对报告中的应用版本、构建标识、资源哈希、runtime 版本、Service Worker 和缓存名称。
- [ ] 将诊断 JSON 与 MatePad 型号、HarmonyOS、夸克浏览器版本和复现步骤一并提交。

## Import And Trust

- [ 1] 文件选择器能选择本地 `.html` 文件。
- [1 ] 拖放或文件选择后显示信任方式对话框。
- [1 ] 陌生文件默认选择安全阅读。
- [1] 医学教材选择交互模式后能打开。
- [1] 安全模式下 hostile fixture 不执行脚本。
- [1] 含外部资源的文件显示缺失资源提示。
- [ ] 安全模式下点击外部或相对链接不会离开当前文档。

## Medical Notebook

- [ ] 横屏下目录可独立收起，正文随之扩展。
- [ ] 横屏下笔记栏可独立收起，正文随之扩展。
- [ ] 章节跳转正确，并同步切换对应笔记页。
- [ ] MathJax 公式在真机上完整渲染。
- [ ] `attenuation` 滑块更新曲线和数值。
- [ ] `pixelsize` 滑块更新 Canvas 和分辨率。
- [ ] `ctwindow` 预设切换灰度。
- [ ] `backprojection` 角度按钮更新图像。
- [ ] `filtercore` 重建核切换更新剖面。
- [ ] `fdkvoxel` 参数滑块更新探测器映射。
- [ ] `mriweight` TR/TE 滑块更新组织信号。
- [ ] 长页面滚动无明显卡顿。
- [ ] 联网和离线状态下，首次打开与重新打开医学文档均无明显长时间空白。
- [ ] 快速滚动、目录跳转和顶部按钮连续操作保持响应。
- [ ] 连续书写、撤销、重做和橡皮擦无明显掉帧。

## Phase 2 Library And adapters

- [ ] 导入 standard、generic、legacy 和复杂固定布局页面后，资料库显示正确适配器。
- [ ] 复杂页面显示固定布局区域批注限制提示。
- [ ] 课程分类、搜索、最近阅读、收藏和待复习筛选可用。
- [ ] 修改资料标题和课程后立即生效。
- [ ] 删除资料只删除所选文档，其他文档笔划和笔记不受影响。
- [ ] 旧版 JSON 选择对应 legacy 文档后成功导入。
- [ ] 同一份旧版 JSON 重复导入到同一文档时显示已导入提示，不产生重复笔划。
- [ ] 错误 JSON 或知识点身份不匹配时显示错误，且不写入数据。

## Phase 2 Reader Navigation

- [ ] 阅读器顶部可切换已导入文档。
- [ ] 切换文档后正文笔划和独立笔记互不串用。
- [ ] 返回资料库或快速切换后，重新打开恢复原阅读位置。
- [ ] 打开文档后立即快速切换，初始 0% 不覆盖原阅读位置。
- [ ] 目录折叠只影响当前分支，后续兄弟章节仍可见。
- [ ] 固定排版与自适应模式切换后正文宽度正确。
- [ ] 笔记栏宽度拖拽跟手，跨 iframe 边界时不失准。

## Handwriting

- [ ] 书写模式下 M-Pencil 能直接写正文批注，不被浏览器平移吞掉。
- [ ] 手指书写关闭时，手指滑动不会生成正文或笔记笔划。
- [ ] M-Pencil 被正确上报为 `pen`，书写实时可见。
- [ ] 如果 M-Pencil 只上报为触摸，记录为兼容性限制，不把它误判为已通过掌拒。
- [ ] M-Pencil 能写独立笔记页。
- [ ] 压感变化会改变笔宽。
- [ ] 快速书写无明显漏点。
- [ ] 快速连续书写时界面保持跟手，退出、切后台或删除笔划前待提交批次已冲刷，刷新后无丢失。
- [ ] 荧光笔颜色和透明度正确。
- [ ] 橡皮擦大小可调，圆形光标跟随笔尖。
- [ ] 小橡皮擦能精确删除单条笔划，大橡皮擦能连续擦除。
- [ ] 页面滚动后，正文橡皮擦仍能命中可见笔迹。
- [ ] 在含展开/收起按钮的 HTML 中，对段落、公式和嵌套块书写后，折叠内容时笔迹一起隐藏，展开后恢复原位；折叠时写在非折叠区域的笔划展开后不得拉伸，旧版外层锚点笔划也不得被压到上方。
- [ ] 撤销、重做和清空行为正确。
- [ ] `pointercancel` 不会留下半条已保存笔划。
- [ ] 手掌接触屏幕不会产生额外笔划。
- [ ] 智能模式下手指可滚动和操作控件。
- [ ] 智能模式下手写笔仍可批注。

## Persistence

- [ ] 写入完成后才显示“已保存”。
- [ ] 刷新页面后正文笔划恢复。
- [ ] 正文笔划随页面滚动保持贴合，不悬浮、不抖动。
- [ ] 快速滚动时正文笔划与文字同步，不出现分层或延迟漂移。
- [ ] 刷新页面后笔记页笔划恢复。
- [ ] 不同目录项的笔记页互不串页。
- [ ] 阅读位置恢复。
- [ ] 切到后台或退出页面后，最新阅读位置仍能保存。
- [ ] 两份文档的笔划互不串用。
- [ ] 强制关闭应用后重新打开，已保存数据仍在。
- [ ] 存储配额不足或权限被拒绝时显示失败，不显示已保存。

## Phase 3 Note Core

- [ ] 新正文笔划在改变字体、正文宽度和固定/自适应排版后仍贴合锚点。
- [ ] 旧版固定宽度笔划和复杂页面固定区域回退保持原有显示，不被新坐标迁移覆盖。
- [ ] 正文与笔记页都不会因第二个触点或手写笔覆盖当前活动笔画。
- [ ] 正文和笔记页的 `pointercancel` 不留下已保存半条笔划。
- [ ] 橡皮擦失败后笔划恢复，仍可撤销先前的历史操作。
- [ ] 撤销、重做或清空写入失败后，历史按钮和后续操作保持正确。
- [ ] 多页笔记中某一页写入失败，不清空其他页或当前页历史。
- [ ] 手动选择笔记页后刷新，恢复到同一文档、revision 和页面。
- [ ] 目录未匹配的旧笔记页显示“未匹配”，仍可打开。
- [ ] 笔记页记录缺失的历史笔划被保留并提示，不被静默删除。
- [ ] 进度写入失败后，较新阅读位置成功保存时不会回退到旧位置。
- [ ] 存储失败后返回或切换文档被阻止，错误状态保持可见。
- [ ] 长文档大量笔迹下连续书写、橡皮擦和撤销无明显掉帧。

## Phase 4 Study Tools

- [ ] 多关键词搜索与课程、收藏、待复习筛选组合正确，结果计数可读，无结果时空状态清晰。
- [ ] 复习列表可切换待复习、学习中、已掌握和全部，统计数字与知识点状态一致。
- [ ] 标记“需复习”后立即进入待复习，刷新后仍保留。
- [ ] 标记“已掌握”后按计划到期，刷新后仍保留复习次数和下次时间。
- [ ] 从复习列表开始复习能跳到当前版本的正确知识点。
- [ ] “备份 JSON”能生成可下载文件，文件名和保存位置符合预期。
- [ ] 恢复备份前显示数据记录数、备份时间和冲突数量。
- [ ] 选择“保留本地数据”只新增缺失记录，不覆盖本地冲突项。
- [ ] 选择“使用备份数据”只覆盖冲突项，未匹配的本地资料、笔迹和笔记仍保留。
- [ ] 损坏、跨文档引用或高于当前数据库版本的备份被拒绝，本地数据不变。
- [ ] 恢复写入失败时显示错误，所有表均回滚，不留下部分数据。
- [ ] 100 MB 备份限制在真机文件选择器和下载行为下表现正确。
- [ ] 管理资料中可导入新版本，并看到文件名、时间、哈希、笔划数和笔记页数。
- [ ] 导入新版本后旧版本笔迹、笔记、学习状态和进度仍保留。
- [ ] 切换版本后正文、安全/交互模式、笔迹、笔记和阅读位置恢复为该版本数据。
- [ ] 当前版本不能删除，删除非当前版本前显示明确确认。
- [ ] 删除版本只删除所选版本，不影响当前版本和其他资料。
- [ ] 从 Dexie v3 升级到 v4 后，文档、revision、锚点、笔划、笔记页、文本笔记、学习状态、进度和设置均保留。
- [ ] v4 迁移后同一文档不同 revision 的阅读进度互不覆盖。
- [ ] 旧版内嵌状态加多份独立 JSON 不会产生重复知识点复习状态。

## Orientation And Layout

- [ ] 横屏显示三栏，正文面积可用。
- [ ] 横屏收起任意侧栏后，正文宽度立即增加且不错位。
- [ ] 横屏同时收起目录栏和笔记栏后，正文占满可用区域，不出现大片空白遮挡。
- [ ] 竖屏目录和笔记栏以抽屉显示。
- [ ] 抽屉遮罩可点击关闭，目录首项与笔记画布不被顶栏、工具栏或通知遮挡。
- [ ] 旋转屏幕后 iframe 和笔记栏尺寸正确。
- [ ] 固定排版与自适应模式切换正确。
- [ ] 长标题、工具栏和按钮文字不重叠。
- [ ] 文档切换下拉框、保存状态和顶部操作按钮在横竖屏都不重叠。
- [ ] 横屏左右安全区、顶部状态栏和底部手势区不遮挡目录、正文、笔记栏或工具栏。
- [ ] 主要按钮、图标、模式、工具、色块、目录项、笔记页下拉框和横屏笔记栏拖拽条的实际触控命中区域至少约 44 px。

## Offline And PWA

以下项目必须在物理 MatePad 上通过 HTTPS 验收；桌面或视口模拟不能勾选：

- [ ] 浏览器菜单中可安装或添加到主屏幕，名称和图标正确。
- [ ] 以独立窗口启动后地址栏隐藏，横竖屏均正常。
- [ ] 首次联网打开后确认 Service Worker 已激活，应用外壳和哈希资源已缓存。
- [ ] 完全断网后冷启动可打开已缓存应用，已导入资料和笔记仍可阅读。
- [ ] 已缓存应用在断网刷新后不出现空白页。
- [ ] 若外壳缓存被清除，首次断网打开显示“应用外壳尚未缓存”错误页。
- [ ] 部署新版本后出现克制的更新提示，不自动刷新当前阅读页面。
- [ ] 离线、更新和存储提示不遮挡正文阅读区域。
- [ ] 正在书写、保存设置、导入或恢复时更新按钮保持禁用。
- [ ] 用户确认更新后重新载入，资料、笔迹、笔记页、复习状态和进度全部保留。
- [ ] 旧 Service Worker 缓存被清理，但 IndexedDB 九表数据未被删除。
- [ ] 存储配额达到警告或临界阈值时显示备份提示。
- [ ] 局域网 HTTP 下显示离线缓存不可用，但 HTML 导入、SHA-256 回退、阅读和本地保存正常。
- [ ] 文件选择器可选择本地 HTML、旧 JSON 和恢复备份文件。
- [ ] 备份 JSON 可下载到预期位置，文件名和文件大小正确。
- [ ] 长时间阅读、频繁翻页、旋转屏幕和大量笔迹下无明显卡顿或内存告警。
- [ ] 双侧栏同时收起后正文占满可用区域，固定排版不保留大片空白。
- [ ] 阅读模式长时间停留后切换到书写模式，手写层首次创建不造成明显闪烁。
- [ ] MathJax 首次排版期间阅读器已可操作，公式完成后正文与笔迹位置正确。

## Automation Boundary

生产 preview 的 Chromium 测试已覆盖 manifest、Service Worker 注册/激活、离线刷新、哈希资源缓存、导航回退、确认式更新、IndexedDB 跨更新保留、HTTP 回退、44 px 触控视口、双侧栏收起布局、大型 MathJax 非阻塞就绪、阅读模式懒加载、锚点按需恢复、目录偏移缓存、进度零重渲染、笔记草稿动画帧合并、增量笔迹渲染和 IndexedDB 批量写入。`0.5.3-dev` 还覆盖默认关闭的真机诊断、导入与 READY/MathJax 时序、内外布局几何、报告隐私过滤和开始记录不重载 iframe。以上结果只证明 Web 平台行为，不能替代华为 MatePad、HarmonyOS/夸克浏览器和 M-Pencil 的真机验收。

## Results

- Passed: ______ / ______
- Failed items: ____________________
- Browser console errors: ____________________
- Follow-up issues: ____________________

## Milestone C Android Emulator Evidence

The following items were verified on MuMu Android 12/API 32 with WebView `110.0.5481.154.1`, not on MatePad hardware:

- [x] Signed APK installs and launches offline.
- [x] Synthetic HTML imports, stylus body stroke persists after reopen, and reading progress restores.
- [x] Same-key version codes `1 -> 2 -> 3` retain documents, revisions, anchors, strokes, note pages, settings, and progress.
- [x] SAF export succeeds after the picker remains open for more than six seconds.
- [x] Corrupt backup is rejected without data loss; conflict resolution can preserve local data.
- [x] Unchanged medical HTML imports in interactive mode; MathJax renders 449 formulas with zero errors.
- [x] All seven medical demos produce observable updates.
- [x] A 33-point stylus body stroke persists in the medical document and appears in a SAF-exported backup.
- [x] Final `versionCode=1` APK clean-emulator install from the final source commit.
- [x] MatePad / HarmonyOS 4.2.0 / Huawei Stylus physical acceptance, conditional pass for personal daily trial with one accepted experience limitation.

See `docs/android-acceptance.md` for details and limits. Emulator checks alone do not authorize MatePad acceptance; the physical result is recorded separately above.

## Maintenance 0.6.1 MatePad Covering Installation

- [ ] 从已安装的 `0.6.0-alpha` version code `1` 覆盖安装 `0.6.1-alpha` version code `2`，无需卸载。
- [ ] 覆盖后资料、正文笔迹、独立笔记、复习状态和阅读进度保留。
- [ ] 删除资料弹窗显示对象和不可撤销提示；取消、关闭和系统返回键均不删除。
- [ ] 确认删除后目标资料消失，其他资料和笔记不受影响；强制停止并重启后目标资料不恢复。
- [ ] 删除非当前版本前显示确认；当前版本仍不可删除。
- [ ] 正文和独立笔记清空显示确认；取消不清空，确认后可撤销恢复。
- [ ] 删除或清空失败时显示可见错误并允许重试。
- [ ] 新版页眉显示 `0.6.1-alpha`，离线启动和原有手写流程正常。
