# 墨境·圣诞 | Ink Christmas

一件可用手势、鼠标或触屏游玩的网页水墨作品。一棵墨粒聚成的圣诞树，散开后成为一幅山水；当前画面也可以保存成带题跋的水墨明信片。

![墨境·圣诞](docs/preview-desktop.jpg)

![散墨后的山水](docs/preview-landscape.jpg)

## 作品特色

- **聚散成画**：同一组粒子可以在立体墨树和二维山水之间过渡，也能幻化成龙卷风、姜饼人和雪花。山水笔形由设计稿离线拟合成点云；宣纸和墨色由程序渲染。
- **手势交互**：张掌散墨、握拳凝形、捏合缩放。不开摄像头也能用鼠标、触屏或键盘游玩。
- **水墨明信片**：用 Canvas 将当前场景和题跋合成为可下载的 PNG。

## 当前状态

主题与水墨概念有辨识度，但当前的交互体验与 UI 审美仍有较大改进空间，需要系统重做和细致打磨。

## 主要架构

| 模块 | 职责 |
| --- | --- |
| `src/ui/`、`src/styles.css` | React 页面、对话框和样式 |
| `src/core/experience.ts` | 输入、体验状态、渲染与资源生命周期 |
| `src/three/` | Three.js 场景、相机、粒子与 GLSL；`art/` 存放设计稿和点云 |
| `src/gesture/` | MediaPipe 关键点识别、姿势分类与状态机 |
| `src/share/postcard.ts` | 明信片绘制和导出 |
| `scripts/` | 测试、模型资源准备与山水拟合 |

项目使用 TypeScript 和 Vite，无需应用后端。摄像头画面在浏览器内处理，应用不上传视频帧。没有 WebGL 时，页面显示静态画卷。

## 本地运行

需要 Node.js 22.12 或更高版本。

```sh
npm ci
npm run dev
```

打开 <http://127.0.0.1:5183>。构建静态站点使用 `npm run build`，输出到 `dist/`。在其他设备上使用摄像头时，通过受浏览器信任的 HTTPS 地址访问。

开发与构建会从 npm 依赖复制 WASM。运行时手部模型优先从站点同域的 `models/` 加载，Google 官方地址只作兜底；同域模型不进 git，在部署构建时由 `npm run assets:vision -- --with-model` 生成。本地若要离线使用，也可先运行同一条命令。

## 验证

- `npm run test:logic`：手势、场景和明信片逻辑。
- `npm run build`：类型检查和生产构建。
- `npm run verify:all`：浏览器回归与多尺寸截图。运行前下载本地手部模型，并安装 Chrome 或 Edge；自动探测不到时可通过 `CHROME_PATH` 指定浏览器。

依赖与模型来源见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## CI 与部署

- **持续集成**：`.github/workflows/ci.yml` 在每次推送到 `main` 或提交 Pull Request 时运行，依次执行 `npm ci`、类型检查（`npm run typecheck`）、逻辑测试（`npm run test:logic`）与生产构建（`npm run build`），Node.js 版本为 22。
- **自动部署**：`.github/workflows/pages.yml` 在推送到 `main` 后构建并发布到 GitHub Pages。构建前先运行 `npm run assets:vision -- --with-model` 生成同域手部模型，产物 `dist/` 因此自带模型与 WASM，不再依赖 Google 服务器。
- **在线演示**：<https://morning-gong.github.io/ink-christmas/>（需先在仓库 Settings → Pages 中将 Source 设为 **GitHub Actions**，首次部署成功后生效。）

## 许可

项目代码使用 [MIT 许可](LICENSE)。上游第三方依赖及模型遵循各自许可。
