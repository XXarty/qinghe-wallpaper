'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { validateConfiguration } = require('app-builder-lib/out/util/config/config')
const { getWindowsInstallationDirName } = require('app-builder-lib/out/targets/targetUtil')
const { name, productName, build } = require('../package.json')
const { nsis } = build
const include = readFileSync(resolve(__dirname, '..', nsis.include), 'utf8').replace(/\r\n/g, '\n')

test('Windows 安装向导允许选择路径，且不主动提权', async () => {
  await validateConfiguration(build, { isEnabled: false })
  assert.ok(build.win.target.includes('nsis'))
  assert.equal(nsis.oneClick, false)
  assert.equal(nsis.allowToChangeInstallationDirectory, true)
  assert.equal(nsis.perMachine, false)
  assert.equal(nsis.allowElevation, false)
  assert.equal(nsis.packElevateHelper, false)
})

test('沿用 0.4 的程序身份及安装目录，卸载保留本地数据', () => {
  assert.equal(name, 'qinghe-wallpaper')
  assert.equal(productName, '青禾')
  assert.equal(build.appId, 'com.xxarty.qinghe')
  assert.equal(nsis.guid, undefined)
  assert.equal(nsis.deleteAppDataOnUninstall, false)
  const app = { productFilename: productName, sanitizedName: name }
  assert.equal(getWindowsInstallationDirName(app, true), getWindowsInstallationDirName(app, false))
})

test('从开始菜单可调用标准卸载程序，清理前检查快捷方式归属', () => {
  assert.equal(nsis.script, undefined)
  assert.equal(nsis.createStartMenuShortcut, true)
  assert.equal(nsis.menuCategory, productName)
  assert.match(include, /Function \.onVerifyInstDir/)
  assert.match(include, /卸载青禾\.lnk/)
  assert.ok(include.includes('CreateShortCut "${QH_REMOVE_LINK}" "$INSTDIR\\${UNINSTALL_FILENAME}" "/currentuser"'))
  assert.ok(include.includes('${IfNot} ${FileExists} "${QH_REMOVE_LINK}"'))
  assert.ok(include.includes('${If} $R0 == $R1'))
  const deletes = include.trim().split(/\r?\n/).map(s => s.trim()).filter(s => /^(Delete\b|RMDir\b)/i.test(s))
  assert.deepEqual(deletes, ['Delete "${QH_REMOVE_LINK}"'])
  assert.doesNotMatch(include, /--delete-app-data|customRemoveFiles|\$APPDATA/i)
})

test('迁移仅改写仍指向旧安装目录的原登录命令，保留 Windows 启动审批状态', () => {
  const macro = name => include.split('!macro ' + name + '\n')[1].split('!macroend')[0]
  const init = macro('customInit')
  const install = macro('customInstall')
  assert.ok(init.includes('ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"'))
  assert.ok(init.includes('${FileExists} "$R0\\${UNINSTALL_FILENAME}"'))
  assert.ok(init.includes('StrCpy $R1 \'"$R0\\${APP_EXECUTABLE_FILENAME}"\''))
  assert.match(init, /ReadRegStr \$R2 HKCU .*QH_LOGIN_RUN.*APP_ID.*\s+\$\{If\} \$R2 == \$R1\s+StrCpy \$qhPreviousLogin \$R1/)
  assert.ok(install.includes('${If} $qhPreviousLogin != ""'))
  assert.ok(install.includes('${AndIf} $qhPreviousLogin != $R1'))
  assert.match(install, /ReadRegStr \$R0 HKCU .*QH_LOGIN_RUN.*APP_ID.*\s+\$\{If\} \$R0 == \$qhPreviousLogin\s+WriteRegStr HKCU .*QH_LOGIN_RUN.*APP_ID/)
  assert.doesNotMatch(install, /QH_LOGIN_APPROVAL/)
  assert.equal(include.match(/WriteRegStr .*QH_LOGIN_RUN/g)?.length, 1)
})

test('卸载只清理 HKCU 中本次安装精确匹配的登录项，升级保留', () => {
  const remove = include.split('!macro customUnInstall\n')[1].split('!macroend')[0]
  assert.ok(remove.includes('${IfNot} ${isUpdated}'))
  assert.ok(remove.includes('ReadRegStr $R0 HKCU "${QH_LOGIN_RUN}" "${APP_ID}"'))
  assert.ok(remove.includes('StrCpy $R1 \'"$INSTDIR\\${APP_EXECUTABLE_FILENAME}"\''))
  assert.match(remove, /\$\{If\} \$R0 == \$R1\s+ClearErrors\s+DeleteRegValue HKCU .*QH_LOGIN_RUN.*\s+\$\{IfNot\} \$\{Errors\}\s+DeleteRegValue HKCU .*QH_LOGIN_APPROVAL/)
  assert.deepEqual(include.match(/DeleteRegValue .*/g), [
    'DeleteRegValue HKCU "${QH_LOGIN_RUN}" "${APP_ID}"',
    'DeleteRegValue HKCU "${QH_LOGIN_APPROVAL}" "${APP_ID}"',
  ])
  assert.doesNotMatch(include, /DeleteRegKey|HKEY_LOCAL_MACHINE|HKLM/)
})
