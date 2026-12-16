import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { packageWallpaper } from '../scripts/wallpaper.mjs'

const html = `<!doctype html><html lang="zh-CN">
<link rel="icon" href="./art/tray.png">
<link rel="stylesheet" href="assets/theme.css">
<script defer src="./assets/main.js"></script></html>`
const css = `
@font-face{src:url('../fonts/qinghe.woff') format('woff'),url(./latin.woff2)}
.crop{background:url(../art/atlas.webp)}.walker{background:url("../art/walk.webp?v=1")}
.window{clip-path:url(#frame)}`
const js = `const frame = "./art/nook.webp", sky = './art/' + scene + '.webp'`
const sources = ['index.html', 'assets/main.js', 'assets/theme.css', 'assets/latin.woff2',
  'art/tray.png', 'art/nook.webp', 'art/bank.webp', 'art/garden.webp', 'art/lane.webp',
  'art/atlas.webp', 'art/walk.webp', 'fonts/qinghe.woff', 'fonts/brush-LICENSE.txt']

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), '青禾 web-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function put(file: string, data: string) {
    mkdirSync(dirname(join(root,file)), { recursive: true })
    writeFileSync(join(root,file), data)
  }
  for (const name of sources) put('dist/' + name, name)
  put('public/art/icon.png', 'preview')
  put('dist/index.html', html)
  put('dist/assets/theme.css', css)
  put('dist/assets/main.js', js)
  return { root, put, build: () => packageWallpaper(root) }
}

test('只打包被引用的网页资源、动态场景、字体授权和本地预览图', t => {
  const { root, put, build } = fixture(t)
  for (const name of ['desktop/main.cjs', 'node_modules/electron/app.exe', 'dist/assets/scene-old.js',
    'dist/assets/main.js.map', 'dist/assets/.env', 'dist/art/private.png', 'dist/desktop/bridge.node']) {
    put(name, root)
  }
  const out = build()
  assert.equal(out, join(root, 'release', 'wallpaper-engine'))
  const manifest = JSON.parse(readFileSync(join(out, 'project.json'), 'utf8'))
  assert.equal(manifest.type, 'web')
  assert.match(manifest.title, /青禾/)
  assert.equal(manifest.file, 'index.html')
  assert.equal(manifest.preview, 'preview.png')
  assert.equal(readFileSync(join(out, manifest.preview), 'utf8'), 'preview')
  const entry = readFileSync(join(out, manifest.file), 'utf8')
  assert.match(entry, /<html data-wallpaper="engine" lang="zh-CN">/)
  assert.equal(readFileSync(join(root, 'dist/index.html'), 'utf8'), html)
  const names = readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
  assert.equal(names.length, sources.length + 2)
  for (const name of sources) {
    const text = readFileSync(join(out,name), 'utf8')
    if (name !== 'index.html') assert.equal(text, readFileSync(join(root,'dist',name), 'utf8'))
    assert(!text.includes(root))
  }
  assert(!JSON.stringify(manifest).includes(root))
})

test('缺少实际场景、脚本中的图片、CSS 字体或图集时保留上一版可用壁纸', t => {
  const { root, put, build } = fixture(t)
  const out = build()
  put('release/desktop.zip','sibling')
  put('release/wallpaper-engine/assets/old.js','stale')
  for (const part of ['art/lane.webp', 'art/nook.webp', 'fonts/qinghe.woff', 'art/atlas.webp']) {
    rmSync(join(root, 'dist', part))
    assert.throws(build, /ENOENT/)
    assert.equal(readFileSync(join(out,part), 'utf8'), part)
    put('dist/' + part, part)
  }
  build()
  assert(!existsSync(join(out, 'assets/old.js')))
  assert.equal(readFileSync(join(root,'release/desktop.zip'), 'utf8'), 'sibling')
})

test('拒绝模块、动态依赖、桌面桥接、3D 代码与项目外路径', t => {
  const { root, put, build } = fixture(t)
  for (const tag of ['<script type="module" src="./assets/main.js">', '<script src="/assets/main.js">',
    '<script src="file:///assets/main.js">', '<script src="https://example.org/main.js">',
    '<script src="%2e%2e/assets/main.js">', '<script src="..\\assets\\main.js">',
    '<script src="./assets/main.js"></script><script src="./assets/extra.js">']) {
    put('dist/index.html', html.replace(/<script[^>]*>/, tag))
    assert.throws(build, /脚本|资源引用/)
  }
  put('dist/index.html', html)
  put('dist/assets/theme.css', 'body{background:url(../../art/secret.png)}')
  assert.throws(build, /资源引用/)
  put('dist/assets/theme.css', css)
  for (const code of ['new WebGLRenderer()', "require('electron')", "import('./scene.js')", '//# sourceMappingURL=src.map']) {
    put('dist/assets/main.js', code)
    assert.throws(build, /WebGL/)
  }
  assert(!existsSync(join(root, 'release')))
})

test('输入与输出目录均不能通过目录链接越出打包范围', t => {
  const { root, put, build } = fixture(t)
  put('external/keep.txt', 'keep')
  for (const name of ['release','dist/art']) {
    const path = join(root,name)
    if (existsSync(path)) rmSync(path, { recursive: true })
    symlinkSync(join(root,'external'),path, process.platform === 'win32' ? 'junction' : 'dir')
    assert.throws(build, /符号链接/)
    assert.deepEqual(readdirSync(join(root,'external')), ['keep.txt'])
  }
})
