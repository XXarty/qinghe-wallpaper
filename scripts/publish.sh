#!/usr/bin/env bash
# Only the dispatch job on main has a write token. No installation code runs here.
set -euo pipefail
version=$(node -p 'require("./package.json").version')
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$GITHUB_REPOSITORY" == XXarty/qinghe-wallpaper ]]
tag="v$version"
previous=$(gh release list --limit 100 --exclude-drafts --exclude-pre-releases --json tagName --jq '.[].tagName')
if [[ -n $previous ]]; then
  highest=$(printf '%s\n' "$previous" "$tag" | sort -V | tail -1)
  [[ "$highest" == "$tag" ]] || { echo '版本号低于已发布版本。'; exit 1; }
fi
[[ "$(gh api "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/$tag" --jq "map(select(.ref==\"refs/tags/$tag\"))|length")" == 0 ]]
mac='Mac 测试包使用免费临时签名，未进行 Developer ID 签名及 Apple 公证，系统可能阻止打开。'
if [[ "$SIGN_MACOS" == true ]]; then
  mac='两种 Mac 安装包均已使用 Developer ID 签名并通过 Apple 公证。'
elif [[ -n $previous ]] && gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .body | grep -q '均已使用 Developer ID 签名'; then
  echo '上一版已签名。请启用 sign_macos，以免已签名用户无法升级。'
  exit 1
fi
(
  cd artifacts/Qinghe-Wallpaper-Engine
  zip -qr "../../Qinghe-$version-wallpaper-engine.zip" index.html project.json preview.png art assets fonts
)
files=(
  "artifacts/Qinghe-windows-latest/Qinghe-$version-win-x64.exe"
  "artifacts/Qinghe-macos-latest/Qinghe-$version-mac-arm64.zip"
  "artifacts/Qinghe-macos-15-intel/Qinghe-$version-mac-x64.zip"
  "Qinghe-$version-wallpaper-engine.zip"
)
for file in "${files[@]}"; do test -s "$file"; done
notes="在独立版「设置 → 版本更新」检查并下载新版。0.6 及更早版本请先手动安装一次。保留原有存档。

- Windows 64 位下载 win-x64.exe。当前安装包没有 Windows 代码签名。
- Apple 芯片下载 mac-arm64.zip，Intel 下载 mac-x64.zip。$mac
- Wallpaper Engine 下载 wallpaper-engine.zip，完整解压并导入 index.html。已有项目可在 Windows 独立版选「检查壁纸包」。

[更新内容和操作说明](https://github.com/$GITHUB_REPOSITORY/blob/$tag/README.md)"
gh release create "$tag" --target "$GITHUB_SHA" --draft --title "青禾 $version" --notes "$notes" "${files[@]}"
# Never expose a partial release to /releases/latest.
metadata=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq ".[] | select(.tag_name==\"$tag\" and .draft)")
test -n "$metadata"
jq -e '.assets | length == 4' <<< "$metadata" >/dev/null
for file in "${files[@]}"; do
  hash=$(sha256sum "$file" | cut -d' ' -f1)
  jq -e --arg name "$(basename "$file")" --arg digest "sha256:$hash" \
    '.assets[] | select(.name == $name and .digest == $digest and .state == "uploaded")' <<< "$metadata" >/dev/null
done
gh release edit "$tag" --draft=false --latest
