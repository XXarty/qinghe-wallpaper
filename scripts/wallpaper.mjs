// Native Node only. Wallpaper Engine opens index.html directly from disk.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = {
  title: '青禾 · 江南慢时光',
  description: '随本地时间变换的江南水彩壁纸，含书房番茄钟、菜圃、河街与 Lo-fi 音乐。',
  type: 'web',
  file: 'index.html',
  preview: 'preview.png',
  general: { properties: {} },
}

// Vite emits one-level directories. Only accept generated web assets, never
// desktop helpers, source maps, arbitrary metadata or an old lazy scene chunk.
const asset = /^(?:assets\/[\w-][\w.-]*\.(?:css|js|woff2?|ttf|otf|webp|png|svg)|art\/[\w-][\w.-]*\.(?:webp|png|jpe?g|svg)|fonts\/[\w-][\w.-]*\.(?:woff2?|ttf|otf))$/i
const unsupported = /\b(?:WebGLRenderer|WebGLRenderingContext|__THREE__|THREE\.REVISION)\b|getContext\(\s*['"]webgl|\bimport\s*\(|\brequire\s*\(\s*['"](?:electron|three|node:)|\bsourceMappingURL\s*=/i

function checkDirectory(dir) {
  if (!lstatSync(dir).isDirectory()) throw new Error('打包目录不能是符号链接或普通文件')
}

function read(path) {
  const info = lstatSync(path)
  if (!info.isFile() || !info.size) throw new Error('壁纸资源必须是非空普通文件')
  return readFileSync(path)
}

export function packageWallpaper(root) {
  const dist = join(root, 'dist')
  const release = join(root, 'release')
  const out = join(release, 'wallpaper-engine')
  for (const folder of ['dist', 'dist/assets', 'dist/art', 'dist/fonts', 'public', 'public/art']) {
    checkDirectory(join(root, folder))
  }
  const entry = read(join(dist, project.file)).toString('utf8')
  const html = entry.replace(/<html(?=[\s>])/i, '<html data-wallpaper="engine"')
  const scripts = html.match(/<script\b[^>]*>/gi) ?? []
  if (entry === html || scripts.length !== 1 || !/\ssrc\s*=/i.test(scripts[0])) {
    throw new Error('需要包含单个本地脚本的 HTML 入口')
  }
  if (/<script\b[^>]*\btype\s*=\s*['"]?module\b|<base\b|\bmodulepreload\b/i.test(html)) {
    throw new Error('请先为 file:// 构建传统脚本，不能使用 module 或 base')
  }

  // The three backgrounds are selected at runtime by PaperScene. Other
  // images, scripts, styles and web fonts are found from their emitted URLs.
  const files = new Set(['art/bank.webp', 'art/garden.webp', 'art/lane.webp'])
  const payload = new Map([[project.file, html], [project.preview, read(join(root, 'public/art/icon.png'))]])
  function link(url, from = project.file) {
    if (/^(?:#|data:)/i.test(url)) return
    const path = decodeURIComponent(url.split(/[?#]/)[0])
    const file = posix.join(posix.dirname(from), path)
    if (/^\/|[:\\\0]/.test(path) || !asset.test(file)) throw new Error('非本地或无效的资源引用 ' + url)
    files.add(file)
  }
  for (const match of html.matchAll(/\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    link(match[1] ?? match[2] ?? match[3])
  }
  if ([...files].filter(file => file.endsWith('.js')).length !== 1) throw new Error('需要单个本地脚本')

  for (const license of readdirSync(join(dist, 'fonts'))) {
    if (/^[\w-]*LICENSE\.txt$/i.test(license)) files.add('fonts/' + license)
  }
  // Set iteration also visits new links discovered while reading CSS and JS.
  for (const file of files) {
    const data = read(join(dist, file))
    if (file.endsWith('.css')) {
      const css = data.toString('utf8')
      if (/@import\b|\bsourceMappingURL\s*=/i.test(css)) throw new Error('请先打包样式及其依赖')
      for (const [, url] of css.matchAll(/url\(\s*['"]?([^'")]+?)['"]?\s*\)/gi)) link(url, file)
    } else if (file.endsWith('.js')) {
      const js = data.toString('utf8')
      if (unsupported.test(js) || /^assets\/(?:scene|three|electron)[.-]/i.test(file)) {
        throw new Error('请先移除 WebGL、桌面依赖和源映射')
      }
      for (const [, url] of js.matchAll(/["'`](\.?\/art\/[^"'`]+?\.(?:webp|png|jpe?g|svg))["'`]/gi)) link(url)
    }
    payload.set(file, data)
  }

  // Complete validation before touching a previous build. Stage the new
  // package separately so a failed write cannot leave half a wallpaper.
  if (!existsSync(release)) mkdirSync(release)
  checkDirectory(release)
  if (existsSync(out)) checkDirectory(out)
  const stage = mkdtempSync(join(release, '.wallpaper-'))
  try {
    payload.set('project.json', JSON.stringify(project, null, 2) + '\n')
    for (const [file, data] of payload) {
      const path = join(stage, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, data)
    }
    rmSync(out, { recursive: true, force: true })
    renameSync(stage, out)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
  return out
}

if (import.meta.main ?? (process.argv[1] === fileURLToPath(import.meta.url))) {
  packageWallpaper(fileURLToPath(new URL('..', import.meta.url)))
  console.log('已生成 Wallpaper Engine 壁纸包 release/wallpaper-engine/')
}
