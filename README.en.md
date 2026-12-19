[简体中文](README.md) · [Source ZIP](https://github.com/HodgeVoch-Lab/-PaperLens/archive/refs/heads/main.zip) · [Detailed guide in Chinese](docs/guide.md) · [Report an issue](https://github.com/HodgeVoch-Lab/-PaperLens/issues)

# PaperLens · A bilingual PDF reader for research

Read an English paper with Chinese translations alongside it. Select a term to see its meaning, pin the translation below the original line, or follow a citation in an AI answer back to the paragraph it came from.

![PaperLens showing an English PDF and the Chinese definition of mutual information](docs/images/reader.png)

## Try it without an API key

Install Node.js 24 and pnpm 11. Extract the source ZIP and open PowerShell in the folder containing `package.json`.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed in the terminal, usually [127.0.0.1:5173](http://127.0.0.1:5173/). Select **mutual information** in the sample abstract. The right panel shows **互信息**. Click **将译文加入原文下方** to put the translation under the line. The interface is in Chinese.

## Read, check and annotate

- Import local PDFs or copy attachments from Zotero. PowerPoint imports require LibreOffice on the host computer.
- Highlight a passage, add margin notes, and search across papers, notes and vocabulary. Export a `.paperlens` copy to continue on an iPad.
- With an AI provider configured, translate a page side by side, ask questions with page references, or compare evidence across 2–5 papers. Check the linked passages before relying on an answer.

## Local storage and AI

Documents and notes live in IndexedDB for the current browser profile and site address. Export important work before clearing site data or changing devices. The offline demo covers selected terms and sentences. Online features send relevant text, context, questions or selected images to the configured provider. See [AI setup](docs/guide.md#离线模拟与-ai).

## License

Source available under [PolyForm Noncommercial 1.0.0](LICENSE). Commercial use requires separate permission. Keep the license and [copyright notice](NOTICE). See [third-party notices](THIRD_PARTY_NOTICES.md) and [contributing](CONTRIBUTING.md).

For a printable writing area beside your paper, try [PDF Kuoye](https://github.com/HodgeVoch-Lab/pdf-kuoye/blob/main/README.en.md).
