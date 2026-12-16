'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { validateConfiguration } = require('app-builder-lib/out/util/config/config')
const { getWindowsInstallationDirName } = require('app-builder-lib/out/targets/targetUtil')
const { name, productName, build } = require('../package.json')
const { nsis } = build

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
  const include = readFileSync(resolve(__dirname, '..', nsis.include), 'utf8')
  assert.match(include, /Function \.onVerifyInstDir/)
  assert.match(include, /卸载青禾\.lnk/)
  assert.ok(include.includes('CreateShortCut "${QH_REMOVE_LINK}" "$INSTDIR\\${UNINSTALL_FILENAME}" "/currentuser"'))
  assert.ok(include.includes('${IfNot} ${FileExists} "${QH_REMOVE_LINK}"'))
  assert.ok(include.includes('${If} $R0 == $R1'))
  const deletes = include.trim().split(/\r?\n/).map(s => s.trim()).filter(s => /^(Delete\b|RMDir\b)/i.test(s))
  assert.deepEqual(deletes, ['Delete "${QH_REMOVE_LINK}"'])
  assert.doesNotMatch(include, /--delete-app-data|customRemoveFiles|\$APPDATA/i)
})
