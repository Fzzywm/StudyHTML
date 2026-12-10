# StudyHTML Deployment

## Deployment Model

StudyHTML 是纯静态 Web 应用。将 `npm.cmd run build` 生成的 `dist/` 内容部署到静态 HTTPS 服务器根路径即可，不需要账户、云服务、数据库服务或在线 AI。

当前 Web App Manifest 和 Service Worker 都使用根路径：

```text
/sw.js
/manifest.webmanifest
/offline.html
/icons/icon-192.png
/icons/icon-512.png
/icons/icon-maskable-512.png
/assets/<content-hash>.js
/assets/<content-hash>.css
```

如果必须部署到子路径，需要同步调整 Vite `base`、manifest 的 `start_url`/`scope`/图标路径、`index.html` 链接和 Service Worker 的 scope 处理；当前版本没有声明子路径部署兼容性。

## HTTPS And Scope

- 正式部署必须使用有效证书的 HTTPS。Service Worker 只在安全上下文注册，localhost 仅用于开发验证。
- `/sw.js` 必须从站点根路径提供，且默认 scope 为 `/`。服务器不得把它重定向到其他脚本或 HTML 页面。
- 若服务器使用 `Service-Worker-Allowed`，当前根路径部署应允许 `/`。
- 导航可以回退到 `index.html`，但 `/sw.js`、`/manifest.webmanifest`、`/offline.html`、`/icons/*` 和 `/assets/*` 必须返回真实文件。
- 不要把这些静态文件放到需要身份验证或会返回登录 HTML 的路径后。

## MIME Types

服务器应至少返回以下内容类型：

| Path | Content-Type |
| --- | --- |
| `.html` | `text/html; charset=utf-8` |
| `.webmanifest` | `application/manifest+json; charset=utf-8` |
| `.js` | `text/javascript` 或 `application/javascript` |
| `.css` | `text/css; charset=utf-8` |
| `.png` | `image/png` |

Web App Manifest 的 MIME 错误会导致安装元数据被浏览器忽略。JavaScript MIME 错误还会使模块脚本无法执行。

### Netlify

仓库包含 `public/_headers`，构建后会复制到 `dist/_headers`。Netlify 会自动应用该文件，为 `/manifest.webmanifest` 返回 `application/manifest+json; charset=utf-8`，同时设置 Service Worker、HTML、图标和哈希资源的缓存头。

使用 Netlify 部署时，将整个 `dist` 文件夹作为发布目录；不要只上传 `index.html`，也不要漏掉 `_headers`、`sw.js`、`manifest.webmanifest`、`offline.html`、`icons` 和 `assets`。

## Cache Headers

Service Worker 自身和 HTML 外壳必须及时更新，哈希资源可以长期缓存：

| Resource | Recommended `Cache-Control` |
| --- | --- |
| `/sw.js` | `no-cache`, `no-store`, `must-revalidate` |
| `/index.html`, `/offline.html` | `no-cache` 或很短的 `max-age`，必须重新验证 |
| `/manifest.webmanifest` | `no-cache` 或很短的 `max-age` |
| `/icons/*` | 短缓存并重新验证，或使用内容哈希文件名 |
| `/assets/*-<hash>.js`, `/assets/*-<hash>.css` | `public, max-age=31536000, immutable` |

不要给 `/sw.js` 设置长期 immutable 缓存，否则浏览器可能无法发现新 worker。应用注册时也使用 `updateViaCache: 'none'`。

## Service Worker Cache Policy

当前缓存名为 `studyhtml-shell-v0.5.3-dev-1`。

- 安装时缓存 `index.html`、`offline.html`、manifest、图标和 HTML 引用的哈希 JS/CSS。
- 导航请求使用 network-first；网络失败时回退到缓存 `index.html`，再回退到 `offline.html`。
- 哈希 JS/CSS 使用 cache-first。缓存匹配忽略 `Vary` 头，因为内容寻址 URL 不依赖请求头变化。
- manifest、离线页和图标使用 cache-first。
- 不缓存 JSON、用户导入 HTML、blob URL 或 IndexedDB 内容。
- 激活时只删除旧的 `studyhtml-shell-*` Cache Storage 条目，不删除 IndexedDB。

Service Worker 不参与资料库持久化。资料、原始 revision、笔迹、笔记页、复习状态、进度和设置仍只保存在当前站点来源的 IndexedDB 中。

## Mixed Content

- 所有应用外壳资源必须从同一个 HTTPS 来源加载。
- 不要通过 HTTP 引入脚本、样式、图片、字体或 manifest。
- 用户导入的外部资源仍由现有安全模型阻止；检测到缺失资源时会提示该文档不是完全离线自包含。
- sandbox iframe 使用不透明来源和严格 CSP，不因 PWA 部署而取消隔离。

## HTTP Fallback

局域网 HTTP 地址不是安全上下文，浏览器不会注册 Service Worker。此时：

- 页面显示“离线缓存不可用”的内联提示。
- HTML 导入、安全/交互模式、阅读、手写、笔记页和 IndexedDB 保存继续工作。
- 内容哈希使用内置 SHA-256 回退。
- 不承诺断网后重新打开应用。

HTTP 可以用于临时局域网排错，但不应作为正式部署方式。

## Release And Update Procedure

1. 更新 `package.json`、`package-lock.json` 和 `src/version.ts` 的版本号。
2. 修改 `public/sw.js` 中的 `CACHE_NAME`，确保新部署的脚本内容发生变化。
3. 执行 `npm.cmd run test` 和 `npm.cmd run build`。
4. 执行 `npm.cmd run test:e2e -- --reporter=line`，验证生产 preview 中的 Service Worker。
5. 先发布新的 `/sw.js`、`index.html`、manifest、图标和哈希资源，再确认服务器缓存头生效。
6. 打开已安装应用，确认资料库页眉版本号更新。
7. 出现“发现新版本”后先完成当前书写，再点击“更新并重新载入”。

新 worker 不会自动刷新页面。存在正文、设置、导入、备份/恢复或数据库写入时，更新按钮保持禁用。用户确认后才会发送 `SKIP_WAITING` 并重新载入。

## Storage And Data Safety

- HTTPS 来源、端口和主机名共同决定 IndexedDB 的站点隔离边界；更换域名或端口相当于新的本地资料库。
- 清除浏览器站点数据会删除资料和笔记。Service Worker 缓存升级不会删除 IndexedDB，但浏览器仍可能因存储压力驱逐站点数据。
- 重要资料应定期使用“备份 JSON”。备份上限为 100 MB，只包含当前九表数据，不包含便携式 HTML、PDF 或 ZIP。
- storage quota 达到 80% 和 95% 时分别显示警告与临界提示；真机配额行为仍需华为 MatePad 验收。

## Verification

```powershell
npm.cmd run test
npm.cmd run build
npm.cmd run test:e2e -- --reporter=line
```

Playwright 使用 production preview，而不是 Vite 开发服务器。真机安装、华为文件选择器、备份下载、存储配额和长时间阅读见 [华为 MatePad 验收清单](huawei-matepad-checklist.md)。
