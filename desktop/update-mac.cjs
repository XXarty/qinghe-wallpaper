'use strict'

// Only called by the main process after an explicit Install click. The
// downloader has already checked the release URL, version, size and SHA-256.
const fs = process.versions.electron ? require('original-fs') : require('node:fs')
const { access, lstat, mkdir, mkdtemp, open, realpath, rm, symlink } = fs.promises
const { join, dirname, resolve, isAbsolute, sep } = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFile, spawn } = require('node:child_process')
const { promisify } = require('node:util')
const { pipeline } = require('node:stream/promises')
const { text } = require('node:stream/consumers')

const run = promisify(execFile)
const id = 'com.xxarty.qinghe'
const invalid = 'Mac 更新包的内容不符合青禾的安装要求，原版已保留。'
class UpdateError extends Error {}
function check(ok, message = invalid) {
  if (!ok) throw new UpdateError(message)
}

// Frameworks contain relative links such as Versions/Current -> A. No part
// of a path or link may refer to a parent or an absolute path. Create links
// last so even a malformed archive cannot redirect a subsequent write.
function clean(path) {
  return !/[\\:\u0000-\u001f\u007f]/u.test(path)
    && path.split('/').every(part => part && part !== '.' && part !== '..')
}

async function unpack(file, directory) {
  const zip = await require('yauzl').openPromise(file, { strictFileNames: true })
  const names = new Set(), links = []
  let total = 0, root
  try {
    check(zip.entryCount > 0 && zip.entryCount <= 25000)
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName.replace(/\/$/, '')
      const key = name.normalize('NFC').toLowerCase()
      const first = name.split('/')[0]
      root ??= first
      check(clean(name) && (root === '青禾.app' || root === 'Qinghe.app') &&
        root === first && !names.has(key) && !entry.isEncrypted())
      names.add(key)
      total += entry.uncompressedSize
      check(Number.isSafeInteger(total) && total <= 1_500_000_000)
      const mode = entry.externalFileAttributes >>> 16
      const kind = mode & 0o170000
      const output = join(directory, name)
      if (entry.fileName.endsWith('/')) {
        check(!kind || kind === 0o040000)
        await mkdir(output, { recursive: true })
        continue
      }
      check(name.startsWith(root + '/Contents/'))
      await mkdir(dirname(output), { recursive: true })
      if (kind === 0o120000) {
        check(name.startsWith(root + '/Contents/Frameworks/') && entry.uncompressedSize < 4096)
        const to = await text(await zip.openReadStreamPromise(entry))
        check(clean(to))
        links.push([output, to])
      } else {
        check(!kind || kind === 0o100000)
        const stream = await zip.openReadStreamPromise(entry)
        await pipeline(stream, fs.createWriteStream(output, { flags: 'wx', mode: mode & 0o111 ? 0o755 : 0o644 }))
      }
    }
  } finally { zip.close() }
  check(root)
  const bundle = join(directory, root)
  for (const [path, to] of links) await symlink(to, path)
  for (const [path] of links) check((await realpath(path)).startsWith(bundle + sep))
  return bundle
}

// Both release archives use a single 64-bit Mach-O slice. No Xcode tools are
// required on the end user's computer to check the CPU type.
async function verifyExecutable(path, arch) {
  const stat = await lstat(path)
  check(stat.isFile() && (stat.mode & 0o111))
  const file = await open(path, 'r')
  try {
    const bytes = Buffer.alloc(16)
    const cpu = { x64: 0x01000007, arm64: 0x0100000c }[arch]
    check((await file.read(bytes)).bytesRead === bytes.length &&
      bytes.readUInt32LE() === 0xfeedfacf && bytes.readUInt32LE(4) === cpu && bytes.readUInt32LE(12) === 2,
    '更新包与这台 Mac 的应用架构不符，原版已保留。')
  } finally { await file.close() }
}

async function inspect(bundle, version) {
  const path = join(bundle, 'Contents/Info.plist')
  check((await lstat(path)).isFile())
  const { stdout } = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path])
  const info = JSON.parse(stdout)
  const name = info.CFBundleExecutable
  check(info.CFBundleIdentifier === id && info.CFBundleShortVersionString === version &&
    info.CFBundlePackageType === 'APPL' && (name === '青禾' || name === 'Qinghe'))
  const executable = join(bundle, 'Contents/MacOS', name)
  check((await realpath(executable)) === executable)
  await verifyExecutable(executable, process.arch)
  return executable
}

async function signingTeam(bundle) {
  let output
  try {
    output = (await run('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], {
      env: { ...process.env, LC_ALL: 'C' },
    })).stderr
  } catch (error) {
    if (error.code === 1 && /not signed at all/.test(error.stderr)) return null
    throw new UpdateError('无法验证 Mac 应用签名，已保留原版。')
  }
  if (/^Signature=adhoc$/m.test(output)) return null
  const team = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(output)?.[1]
  check(team && /^Authority=Developer ID Application:/m.test(output), '未识别到可信的开发者签名，已保留原版。')
  return team
}

async function reveal(current, next, reason) {
  await run('/usr/bin/open', ['-R', current])
  await run('/usr/bin/open', ['-R', next])
  return { quit: false, message: reason + '访达已显示新版和原版。请退出青禾后将新版拖至原位置，并遵循系统安全提示。' }
}

// A native helper waits until Electron exits, then verifies the bundle a
// second time and swaps the two directories on the same volume. Never invoke
// an elevated installer or launch the replacement executable directly.
function prepare(helper, current, next, team, version) {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [current, next, team, version], {
      detached: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    const timeout = setTimeout(() => { child.kill(); fail() }, 15_000)
    function fail() {
      clearTimeout(timeout)
      reject(new UpdateError('无法启动更新助手，原版已保留。'))
    }
    child.once('error', fail)
    child.once('exit', fail)
    child.stdout.once('data', data => {
      if (data.toString().trim() !== 'ready') return fail()
      clearTimeout(timeout)
      child.off('exit', fail)
      child.stdout.destroy()
      child.unref()
      resolve({ quit: true })
    })
  })
}

async function installMac({ file, version, app }) {
  let staging
  try {
    check(process.platform === 'darwin' && app.isPackaged && isAbsolute(file) && (await lstat(file)).isFile())
    const exe = await realpath(app.getPath('exe'))
    const current = resolve(dirname(exe), '../..')
    check(current.endsWith('.app') && exe === await realpath(process.execPath) &&
      !current.includes('/AppTranslocation/'), '请先将青禾移到“应用程序”或自选文件夹，重新打开后再更新。')
    check(await inspect(current, app.getVersion()) === exe)
    const info = await lstat(current)
    let writable = true
    try { await access(dirname(current), fs.constants.W_OK) } catch { writable = false }
    const data = await realpath(app.getPath('userData'))
    const sameVolume = (await lstat(data)).dev === info.dev
    // Keep the prepared bundle outside the download cache so the downloader
    // can remove its ZIP even if the user still needs to use Finder.
    const parent = sameVolume || !writable ? data : dirname(current)
    staging = await mkdtemp(join(parent, '青禾-更新-'))
    const marker = ['0083', Math.floor(Date.now()/1000).toString(16), 'Qinghe', randomUUID()].join(';')
    await run('/usr/bin/xattr', ['-w', 'com.apple.quarantine', marker, file])
    const next = await unpack(file, staging)
    await inspect(next, version)
    await run('/usr/bin/xattr', ['-rw', 'com.apple.quarantine', marker, next], { timeout: 60_000 })
    const oldTeam = await signingTeam(current), newTeam = await signingTeam(next)
    check(!oldTeam || newTeam === oldTeam, '新版本的开发者签名不匹配，原版已保留。')
    if (!newTeam) return await reveal(current, next, '测试包没有开发者签名，不能自动替换。')
    try {
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', next], { timeout: 60_000 })
      await run('/usr/sbin/spctl', ['--assess', '--type', 'execute', next], { timeout: 60_000 })
    } catch {
      throw new UpdateError('新版本未通过 macOS 安全检查，原版已保留。')
    }
    if (!writable) return await reveal(current, next, '当前安装目录不可写，无法自动替换。')
    if (!oldTeam) {
      const { response } = await require('electron').dialog.showMessageBox({
        type: 'question', message: '是否更新到已签名的青禾？',
        detail: '当前版本没有开发者签名。新版已通过 macOS 安全检查，开发者团队为 ' + newTeam + '。',
        buttons: ['取消', '安装并重新启动'], defaultId: 0, cancelId: 0,
      })
      check(response === 1, '已取消安装，保留当前版本。')
    }
    const helper = join(current, 'Contents/Resources/QingheUpdate')
    await verifyExecutable(helper, process.arch)
    return await prepare(helper, current, next, newTeam, version)
  } catch (error) {
    // Only private staging before handoff is eligible for cleanup.
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => {})
    if (error instanceof UpdateError) throw error
    throw new UpdateError('无法验证或展开 Mac 更新包。请检查磁盘空间和写入权限，原版已保留。')
  }
}

module.exports = { installMac, unpack, inspect, verifyExecutable }
