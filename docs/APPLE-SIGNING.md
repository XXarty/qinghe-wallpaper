# 给青禾的 Mac 版签名并公证

**日常构建免费，无需会员。** 青禾默认在两种 Mac 上使用本地临时签名（ad hoc），无需 Apple 凭据，不会提交公证。它可以验证文件完整性，无法证明开发者身份，macOS 仍可能阻止打开。下载和校验更新可在应用内完成，最后在访达确认替换。仅在日后自愿选择付费分发时才需要下面的步骤。

青禾以 ZIP 里的「青禾.app」在 GitHub 分发。要让用户从浏览器或应用内更新后正常通过 macOS 安全检查，需要 **Developer ID Application** 签名和 Apple 公证。Apple 芯片和 Intel 包可以共用同一张证书，各自编译、签名、公证并验证。无需上架 Mac App Store，也无需给 ZIP 另办 Installer 证书。

**开始前**　准备一台 Mac、已开启双重认证的 Apple 账户和仓库管理权限。申请证书、确认协议、付款和保存私钥由账户持有人本人完成。0.7.0 提供可选的签名流程，第一次公开的 0.7.0 测试包没有 Developer ID 签名。

## 1. 加入 Apple Developer Program

已有有效会员可跳过注册。在 [Apple Developer Program](https://developer.apple.com/programs/enroll/) 按提示选择个人或组织。年费为 99 美元或当地等值价格，以结算页面为准。个人会员使用真实姓名，签名信息会向接收应用的人显示开发者身份。组织申请通常还要准备 D‑U‑N‑S 编号与授权证明。

在 [Apple Developer 账户](https://developer.apple.com/account/) 的 Membership details 中记下 **Team ID**，由 10 位大写字母和数字组成。确认团队的最新协议已接受。创建下面这张本地证书需要 Account Holder 身份。

## 2. 创建可以导出的签名证书

1. 在 Mac 用 Spotlight 打开「钥匙串访问」。从屏幕顶部的「钥匙串访问」菜单进入「证书助理 → 从证书颁发机构请求证书…」。
2. 填入邮箱和常用名称，CA 电子邮件地址留空，选「存储到磁盘」。保存得到的 `.certSigningRequest` 申请文件。配套私钥已生成在这台 Mac 的钥匙串中。
3. 打开 [Certificates](https://developer.apple.com/account/resources/certificates/list)，点 **+**，在 Software 下选 **Developer ID Application**。如先看到 Developer ID，继续进入并选择 Application。按提示上传刚才的申请文件，下载 `.cer`。
4. 在生成请求的同一台 Mac 上双击 `.cer` 安装。在「登录 → 我的证书」中找到 `Developer ID Application: 姓名或组织 (TEAMID)`。展开左侧箭头，应能看到私钥。只有证书时请回到生成申请文件的那台 Mac。
5. 选中这项带私钥的证书，右键导出为受密码保护的 `.p12`。设置一个新的强密码，保留加密备份。证书和私钥放在仓库之外。仅有 `.cer` 无法在 GitHub 运行器签名。

在 Mac 终端可检查本地代码签名身份，确认名称和 Team ID 一致。

```sh
security find-identity -v -p codesigning
```

[Apple 的 CSR 步骤](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/) · [创建 Developer ID 证书](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/)

## 3. 只把凭据交给受保护的构建环境

在 [Apple 账户](https://account.apple.com/) 的「登录与安全 → App 专用密码」生成一个仅用于青禾公证的密码。保留 Apple 账户的双重认证。公证使用这个专用密码。

在 [青禾仓库的 Environments](https://github.com/XXarty/qinghe-wallpaper/settings/environments) 新建或打开 **mac-signing**。将可用分支限制为 `main`，按需设置 Required reviewers，发布前检查工作流和待签名代码。进入 **Environment secrets → Add environment secret**，添加以下五项。名称必须完全一致。

| Secret | 填写内容 |
| --- | --- |
| `CSC_LINK` | 整个加密 .p12 文件的单行 Base64 文本 |
| `CSC_KEY_PASSWORD` | 导出该 .p12 时设置的密码 |
| `APPLE_ID` | 加入该开发者团队的 Apple 账户邮箱 |
| `APPLE_APP_SPECIFIC_PASSWORD` | 刚刚生成的 App 专用密码 |
| `APPLE_TEAM_ID` | Membership details 里的 Team ID |

例如，把证书保存在 Mac 下载目录，文件名为 `Qinghe.p12` 时，可在本机终端运行下面一行，结果直接进入剪贴板。替换为实际文件路径。将内容只粘贴到 `CSC_LINK` 的 Secret 输入框，保存后清空剪贴板。若启用了跨设备剪贴板或剪贴板历史，请先关闭。

```sh
base64 -i "$HOME/Downloads/Qinghe.p12" | tr -d '\n' | pbcopy
```

Base64 只是编码。请勿将上述内容、私钥、专用密码、Apple 主密码或验证码发到聊天、Issue、Actions 输入框或提交到仓库。不要将密钥放入普通 Variables。公开仓库尤其要限制工作流修改权限，不要授权未审查的分支访问签名环境。

## 4. 先试签，再发给用户

1. 打开 [Actions → Desktop packages](https://github.com/XXarty/qinghe-wallpaper/actions/workflows/desktop.yml)，点击 **Run workflow**，选择 `main`。
2. 首次只勾选「用 Developer ID 签名并公证两种 Mac 包」。让发布选项保持关闭。需要审批时，由有权限的人核对提交后批准两台 Mac 运行器。普通推送只构建测试包。
3. 两个 Mac 任务会各自运行 `npm run pack:signed`，启用 Hardened Runtime，提交 Apple 公证并装订票据，随后重新解开实际 ZIP，验证应用、定位组件、更新助手、原生模块和系统信任。凭据缺失、公证超时或验证失败都会中止。可下载 Actions 产物，解开外层归档后，在两种芯片上分别试用。
4. 要让已安装的 **0.7.0** 发现签名版，先在受信任的主分支准备 **0.7.1 或更高** 的新版本，确保 `package.json` 和 `package-lock.json` 一致。例如在干净工作区运行 `npm version patch --no-git-tag-version`，检查改动并提交到主分支。不要覆盖已经公开的原版本。
5. 确认后再次运行同一工作流，**同时勾选签名和发布**。全部任务成功后，仓库创建草稿并核对四个文件的 SHA-256，最后一次性公开版本。安装了 0.7.0 的用户可在「设置 → 版本更新」中获取。首次从未签名版本切换会提示确认团队 ID，请与本人的团队核对。后续签名更新要求同一 Team ID。

如 Mac 本机已通过安全方式注入相同的五项环境变量，也可使用 Node.js 24 和 Xcode，在仓库根目录运行 `npm ci` 后运行 `npm run pack:signed`，输出为本机架构的 ZIP。普通 `npm run pack` 生成未用 Developer ID 签名的测试包。

## 5. 安装前复核

在干净的 Mac 上从发布渠道下载并解压。将下面路径改为实际位置。核对签名中有 `Developer ID Application`、自己的 Team ID、有效公证票据和系统的 `accepted` 结果。

```sh
APP="$HOME/Downloads/青禾.app"
codesign -dv --verbose=4 "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
xcrun stapler validate "$APP"
spctl --assess --type execute --verbose=4 "$APP"
```

如果出现找不到签名身份，先核对私钥、证书有效期和 Team ID。公证认证失败时核对团队协议与 App 专用密码。不要关闭 Gatekeeper 来完成验收。签名不自动授予定位或辅助功能权限，这两项仍由用户自行决定。

[Apple 公证文档](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) · [App 专用密码](https://support.apple.com/102654)
