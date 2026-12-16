# PaperLens 首次 GitHub 发布

准备使用的仓库名称为 `HodgeVoch-Lab/PaperLens`，公开性为 Public。当前目录是后续开发的源码工作区。

## 发布前确认

- 本项目采用 PolyForm Noncommercial 1.0.0，源码公开、限制商业使用。发布时保留 LICENSE 和 NOTICE，准确使用“源码公开、非商业许可”说明。
- 发布图标为 `public/paperlens.svg` 及其 PNG 导出版本。此前的小兽图案保存在被忽略的本地目录中。
- 检查提交者邮箱。建议在 GitHub「Settings → Emails」查到自己的隐私邮箱，再对本仓库执行 `git config user.email "你的 GitHub 隐私邮箱"`。
- 检查 `git status`、`pnpm check:publish`、`pnpm test` 和 `pnpm build`。
- 曾在聊天或其他位置公开过的 API Key，应到对应服务商控制台轮换。源码排除规则只能防止将本地密钥加入仓库。

## 创建并上传

在 GitHub 新建 `PaperLens` 仓库，选择 Public，保持空仓库，README、许可证和 gitignore 使用本地已经准备的版本。

在项目根目录运行下面的命令，先检查暂存内容，再创建首个提交。

```powershell
git add .
pnpm check:publish
git commit -m "Initial source release under noncommercial license"
git remote add origin https://github.com/HodgeVoch-Lab/PaperLens.git
git push -u origin main
```

若 `origin` 已经存在，先用 `git remote -v` 核对地址。GitHub 登录可通过 Git Credential Manager 的浏览器提示完成。

## 发给朋友的安装包

源码上传完成后，可使用现有 Windows 打包脚本生成便携 ZIP。在 GitHub 仓库的 Releases 中创建版本，将 `release/` 中的 Windows 便携 ZIP 作为附件上传。源码已经由 GitHub 保存。

GitHub 常规仓库的单文件上限为 100 MiB。项目支持导入 400 MB 文献，这些个人文献通过应用导入，安装包通过 Releases 分发。

## 后续更新

```powershell
git status
git add .
pnpm check:publish
pnpm test
pnpm build
git commit -m "Describe the change"
git push
```

## 本次上传范围

包括 `src/`、`server/`、`scripts/`、`tests/`、项目配置、依赖锁定文件、公开说明与演示素材。`.env`、`.local/`、`node_modules/`、`dist/`、`release/`、测试输出、私人文献和文献包由忽略规则排除。
