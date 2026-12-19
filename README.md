![PaperLens 文献翻译与精读助手，选中 mutual information 后查看中文释义](docs/images/cover.png)

[**English**](README.en.md) · [快速开始](#快速开始) · [完整指南](docs/guide.md) · [下载源码 ZIP](https://github.com/HodgeVoch-Lab/-PaperLens/archive/refs/heads/main.zip) · [反馈问题](https://github.com/HodgeVoch-Lab/-PaperLens/issues)

# PaperLens · 文献翻译与精读

读英文论文时，选中一个术语就能查看中文释义，把译文放回原句下方。想核对 AI 回答的依据，点引文页码就能回到 PDF 对应段落。

**Windows 浏览器 · iPad Safari · 本地文献库 · [非商业许可](LICENSE)**

## 先试一次划词翻译

首次打开会载入示例论文 *Notes on Information Theory*。选中摘要里的 **mutual information**，右侧会显示“互信息”。点「将译文加入原文下方」，再读这句话时就能直接看到译文。这个示例无需 API 密钥。

![PaperLens 实际界面，左侧是文献库，中间选中了英文术语，右侧显示互信息的中文解释和原文上下文](docs/images/reader.png)

## 快速开始

准备 Node.js 24 和 pnpm 11。下载并解压上方的源码 ZIP，在包含 `package.json` 的目录打开 PowerShell。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

在浏览器打开终端显示的地址，默认是 [127.0.0.1:5173](http://127.0.0.1:5173/)。如果想生成可双击启动的 Windows 便携版，见[打包方法](docs/guide.md#打包-windows-便携版)。

| 阅读时想做什么 | 从哪里开始 |
| --- | --- |
| 对照中英文读一整页 | 点「翻译本页」，译文在左、原文在右。可用术语库固定专业词汇的译法。 |
| 核对一条结论 | 在「问答」中勾选「全文问答（附出处）」，点击回答中的页码回看原文。 |
| 比较几篇论文的方法和指标 | 打开「论文证据对照」，选 2–5 篇文献。也可以并排阅读两份 PDF。 |
| 整理精读笔记 | 高亮原文、写页边笔记，或把解释加入本页笔记。全库搜索可找回批注和词汇。 |
| 接着读 Zotero 里的论文 | [从 Zotero 导入](docs/guide.md#从-zotero-导入)本地副本，保留返回原条目的入口。 |
| 带着笔记换到 iPad | [导出文献包](docs/guide.md#在-ipad-查看-windows-上的笔记)，在另一台设备导入副本。 |

## 哪些内容会发给 AI？

阅读、批注和搜索可在本地完成。离线示例只覆盖部分术语和例句。整页翻译、全文问答和论文证据对照需在「AI 设置」中[接入服务](docs/guide.md#离线模拟与-ai)，相关文字、上下文、问题或框选图片会发送给所选服务。请先确认文献允许这样使用。

文献和笔记保存在当前浏览器的 IndexedDB 中。切换浏览器、设备或端口会打开另一份文献库，清除网站数据会删除本地记录。重要文献请提前导出文献包。

## 文档与许可

[使用与开发指南](docs/guide.md) · [参与贡献](CONTRIBUTING.md) · [版权声明](NOTICE) · [第三方组件与素材](THIRD_PARTY_NOTICES.md)

本项目源码公开，按 [PolyForm Noncommercial 1.0.0](LICENSE) 许可，可按条款进行非商业使用、修改和分发。请保留许可证与版权声明，商业使用需另行获得授权。

**还想在平板上手写推导？** 用 [PDF 扩页神器](https://github.com/HodgeVoch-Lab/pdf-kuoye) 给讲义加一栏网格，再导入常用的笔记应用。
