# 第三方组件与素材

PaperLens 自有代码与本项目绘制的书本图标按根目录的 PolyForm Noncommercial 1.0.0 许可证发布，附带 NOTICE 版权声明。第三方组件和素材适用各自许可证。

| 组件 | 许可证 | 上游 |
| --- | --- | --- |
| React、React DOM | MIT | https://github.com/facebook/react |
| TypeScript | Apache-2.0 | https://github.com/microsoft/TypeScript |
| PDF.js / pdfjs-dist | Apache-2.0 | https://github.com/mozilla/pdf.js |
| Tiptap 开源编辑器组件 | MIT | https://github.com/ueberdosis/tiptap |
| Lucide | ISC | https://github.com/lucide-icons/lucide |
| KaTeX | MIT | https://github.com/KaTeX/KaTeX |
| Vite、React 插件 | MIT | https://github.com/vitejs/vite |
| Playwright | Apache-2.0 | https://github.com/microsoft/playwright |
| Node.js（Windows 便携包） | MIT，另含第三方声明 | https://github.com/nodejs/node/blob/main/LICENSE |

构建脚本会从已安装的 PDF.js 复制字体、字符映射、WASM 和色彩配置及其许可文件。Windows 打包脚本会收集依赖许可，随便携包放入 `licenses/`。

PPT 转换需要另行安装 LibreOffice，其发行版及许可证由 LibreOffice 项目提供。

## 图标素材

`public/paperlens.svg` 是为 PaperLens 绘制的通用书本图形，`public/paperlens.png` 从该矢量图导出。此前用户提供的小兽图案没有公开使用授权，已替换为书本图形并排除在待发布源码之外。

## 示例文献

`public/reading-sample.pdf` 是项目附带的三页信息论阅读演示。公开源码只包含该示例文献。导入的论文、教材、演示文稿及用户笔记保存在各自浏览器中。
