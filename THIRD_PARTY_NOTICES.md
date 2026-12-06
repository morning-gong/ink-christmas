# Third-party notices

本项目在运行与构建时使用以下开源软件。各软件版权归其作者所有，具体许可文本以各包内 LICENSE 文件为准。

| 软件 | 版本范围 | 许可 | 用途 |
| --- | --- | --- | --- |
| [three](https://github.com/mrdoob/three.js) | ^0.187.0 | MIT | WebGL 场景、相机、几何、Shader |
| [react](https://github.com/facebook/react) | ^19.3.1 | MIT | UI 渲染 |
| [react-dom](https://github.com/facebook/react) | ^19.3.1 | MIT | DOM 挂载 |
| [vite](https://github.com/vitejs/vite) | ^8.3.8 | MIT | 开发服务器与生产构建 |
| [typescript](https://github.com/microsoft/TypeScript) | ^5.9.3 | Apache-2.0 | 类型系统 |
| [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) | ^6.3.0 | MIT | React 的 Vite 插件 |
| [@mediapipe/tasks-vision](https://github.com/google-ai-edge/mediapipe) | ^1.2.3 | Apache-2.0 | MediaPipe Hand Landmarker 推理 |
| [puppeteer-core](https://github.com/puppeteer/puppeteer) | ^25.18.1 | Apache-2.0 | 端到端验证（仅开发） |

## MediaPipe Hand Landmarker 模型

Google MediaPipe 的 WASM 从 npm 依赖复制，手部关键点模型由浏览器或可选下载命令从官方地址取得。源码仓库不随附这些文件。使用或再分发时请遵循相关上游许可与模型说明：

- <https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker>
- <https://github.com/google-ai-edge/mediapipe>

代码中的 CDN 兜底地址为 MediaPipe 官方模型存储：

`https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`

## 视觉素材

宣纸、墨树、雪点和印章由代码绘制；山水轮廓基于设计稿拟合。仓库不包含字体文件。页面字体使用系统中可用的宋体/思源宋体候选栈，若无对应字体则回退到系统衬线字体。
