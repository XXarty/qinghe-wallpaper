import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

if (process.platform === 'darwin') {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const arch = { arm64: 'arm64', x64: 'x86_64' }[process.arch]
  if (!arch) throw new Error('不支持当前 Mac 架构')
  const output = '.native/QingheLocation.dylib'
  mkdirSync(new URL('../.native/', import.meta.url), { recursive: true })
  execFileSync('xcrun', [
    'swiftc', '-swift-version', '5', '-parse-as-library', '-emit-library', '-Osize',
    '-module-name', 'QingheLocation', '-target', arch + '-apple-macosx11.0',
    '-framework', 'CoreLocation', '-Xlinker', '-install_name', '-Xlinker', '@rpath/QingheLocation.dylib',
    'build/Locate.swift', '-o', output,
  ], { cwd: root, stdio: 'inherit' })
  // Verify the C entry points without creating a location manager on CI.
  const symbols = execFileSync('xcrun', ['nm', '-gj', output], { cwd: root, encoding: 'utf8' })
  for (const name of ['Start', 'Poll', 'Stop']) {
    if (!symbols.includes('_qingheLocation' + name)) throw new Error('系统定位组件缺少接口 ' + name)
  }
  execFileSync('xcrun', [
    'swiftc', '-swift-version', '5', '-parse-as-library', '-Osize', '-target', arch + '-apple-macosx11.0',
    '-framework', 'AppKit', 'build/UpdateMac.swift', '-o', '.native/QingheUpdate',
  ], { cwd: root, stdio: 'inherit' })
}
