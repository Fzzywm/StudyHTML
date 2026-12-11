# StudyHTML 私有托管说明

更新日期：2026-12-12

## 当前状态

本仓库是经过隐私清理的独立源码快照，已按用户授权完成 GitHub 私有托管。它不继承原始开发仓库的 Git 历史，也不是已验收 `0.6.0-alpha` APK 的实际构建提交。

截至 2026-12-11：

- GitHub 私有仓库已创建：`https://github.com/Fzzywm/StudyHTML`。
- 远程名称为 `origin`，`main` 已推送并验证，托管 HEAD 为 `f44bfdea504036f9be4fa7b0102acf1f78b4f0d7`。
- 标签 `baseline/0.6.0-alpha` 已指向隐私清理基线 `823e9ac80be16d21841a3fe3102be2803e8dbfa3`，不是原始 APK 构建提交或发布标签。
- 当前 `0.6.1-alpha` 专项维护在本地分支 `codex/maintenance-0.6.1` 进行；本轮未获推送授权，不推送该分支、不合并远程 `main`、不发布 Release。
- 修订候选的 APK 源码提交为 `9fadf2a20398137c423a538864e8f8d36811b55b`，构建标识为 `9fadf2a-bad0eb181172`；后续文档提交与 APK 源码提交保持区分。旧 `595ac8e` 候选单独保留，不覆盖。
- 旧 `595ac8e` 最小审查包已在本地生成并解包校验通过，包含 191 个文件和 190 条 SHA-256 记录；修订版改用小型增量复审材料，不重做全量 ZIP。两者均未推送 GitHub。
- 仓库可见性保持 `Private`，未启用 Pages、CI/CD 或外部部署。

## 原始验收基线

| 项目 | 值 |
| --- | --- |
| 已验收版本 | `0.6.0-alpha` |
| applicationId | `com.studyhtml.app` |
| versionCode | `1` |
| 原始已验收源码提交 | `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` |
| 已验收构建标识 | `d2b6a99-43da4d445027` |
| 原始文档归档提交 | `861c74b616c923ee87e23bc17feb8672f44d067b` |
| 已验收 APK SHA-256 | `172ec216eb6a77d18137dac803214a88431b5dc63dfe5f21ffca94693a357c5f` |
| 签名证书 SHA-256 | `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380` |
| 隐私清理基线提交 | `823e9ac80be16d21841a3fe3102be2803e8dbfa3` |
| GitHub 私有托管 HEAD | `f44bfdea504036f9be4fa7b0102acf1f78b4f0d7` |

原始 APK、签名材料、构建 sidecar、审查 ZIP 和完整开发历史仍保留在原始开发仓库。新仓库提交哈希与原始提交不同，不能用于声称重新构建了已验收 APK。

## 排除与脱敏范围

未纳入本仓库：

- 私人医学成像复习 HTML 教材及其任何历史版本。
- 私人笔记、学习进度、数据库、JSON 备份和真机诊断原始数据。
- APK、AAB、签名私钥、keystore、签名密码和本地签名配置。
- `.git`、依赖目录、构建输出、缓存、审查 ZIP、临时文件和本地 QA sidecar。
- `docs/source-audit.md`、`docs/regression-baseline.md`、`docs/phase2-gap-audit.md` 至 `docs/phase5-gap-audit.md`。
- `docs/superpowers/` 历史计划与规格，以及 `docs/evidence/` 截图。

在托管副本中完成的清理：

- 移除私人教材文件名、识别性哈希、诊断文件名和不必要的真实设备型号。
- 将大型教材专项测试改为读取 `local-test-data/medical-textbook.html` 或 `STUDYHTML_TEST_TEXTBOOK` 指定的本地路径。
- 缺少本地样本时，对应测试会失败，不会静默跳过或标记为通过。
- 审查包脚本不再包含私人教材文件名或哈希常量。
- 扩展 `.gitignore`，覆盖签名材料、环境凭据、私人教材目录、数据库、诊断、日志、APK/AAB、审查归档和本地缓存。

建立托管基线时，`src/`、`android/`、`public/` 以及 `package.json`、`package-lock.json`、`index.html`、Playwright、TypeScript 和 Vite 配置共 121 个文件与原始基线逐字节一致。该陈述属于隐私清理基线；后续经授权的 `0.6.1-alpha` 维护会按实际 diff 记录业务源码、测试和版本变更。

## 本地安全检查

建立基线时完成：

- 171 个文件按检查后的清单复制，未复制原始 `.git`。
- 已知私人教材 SHA-256 在全目录文件中匹配数为 0。
- 从私人教材提取 1226 段正文特征，与 143 个候选文本文件比对，匹配数为 0。
- 私人文件名、诊断文件名、设备型号和识别性哈希扫描匹配数为 0。
- 常见 GitHub Token、云访问密钥、私钥和密码赋值模式扫描未发现匹配。
- 未包含 GitHub Actions 工作流，首次推送不会触发构建、部署或发布任务。
- 新仓库从干净根提交开始，没有共享对象库、alternates 或原始历史引用。

`git diff --cached --check` 在首次根提交上报告 `src/core/backup.ts:443` 存在文件末尾空行。该文件与原始基线完全一致，本轮未为格式问题改动业务源码。

建立基线时没有重新运行完整 Vitest、Playwright、Kotlin 测试，也没有重新构建、签名或安装 APK。文档中的历史测试计数继续保持其原始提交归属，不作为隐私清理基线的新测试结果。

## 后续维护方案

- 原始开发仓库继续作为完整历史、私人教材和既有验收证据的保留位置。
- 本干净仓库已成为主要开发仓库；原始开发仓库继续保留完整历史、私人教材、既有验收 APK 和签名构建环境。
- 私人教材通过被忽略的 `local-test-data/` 或外部本地路径提供，不进入 Git。
- 本地签名材料始终独立保存，不进入 GitHub。
- 后续修改在本仓库正常提交；push、Pull Request、公开和 Release 都需要用户进一步明确授权。
- 不长期人工复制整个项目目录，不自动合并两个不同历史的仓库。
- 已验收 APK 与新源码的对应关系必须继续如实记录，不能把托管基线标签当作发布标签。

## 远程授权边界

首次私有托管已由用户授权并完成，允许范围仅为：

- 创建 `Fzzywm/StudyHTML`，可见性为 `Private`。
- 不自动初始化 README、LICENSE 或其他文件。
- 推送 `main` 和 `baseline/0.6.0-alpha` 标签。
- 不强制推送、不公开仓库、不发布 Release、不启用 Pages 或外部部署。

远程验证已完成。当前 `0.6.1-alpha` 维护分支只允许本地提交和本地交付；未经进一步授权，不推送 GitHub、不合并远程 `main`、不公开仓库、不发布 Release。

## 未来开源待办

当前不添加正式 LICENSE，也不启动公开发布。未来另行确认：

- 开源许可证，MIT 仅作为候选。
- npm、Android、公共资源和内联第三方库授权。
- 第三方版权与许可声明。
- 可公开分发的通用交互式 HTML 演示教材。
- 用户安装与使用说明、英文或双语 README。
- 贡献指南、安全问题报告说明、安全扫描和推送保护。
- 公开 APK Release 流程与公开版本验收。
