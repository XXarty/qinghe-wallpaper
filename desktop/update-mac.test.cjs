'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { crc32 } = require('node:zlib')
const { mkdtemp, writeFile, readFile, rm, realpath, mkdir } = require('node:fs/promises')
const { unpack, inspect, verifyExecutable } = require('./update-mac.cjs')

// Small stored ZIP fixtures preserve the Unix type bits used for frameworks.
function zip(entries) {
  const files = [], directory = []
  let offset = 0
  for (const [name, content = 'data', mode = 0o100644] of entries) {
    const path = Buffer.from(name), bytes = Buffer.from(content)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt32LE(crc32(bytes), 14)
    local.writeUInt32LE(bytes.length, 18)
    local.writeUInt32LE(bytes.length, 22)
    local.writeUInt16LE(path.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(0x314, 4)
    local.copy(central, 6, 4, 30)
    central.writeUInt16LE(mode, 40)
    central.writeUInt32LE(offset, 42)
    files.push(local, path, bytes)
    directory.push(central, path)
    offset += local.length + path.length + bytes.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(Buffer.concat(directory).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...files, ...directory, end])
}

async function fixture(t) {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'qinghe-mac-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
async function extract(t, entries) {
  const dir = await fixture(t)
  const archive = join(dir, 'bundle.zip')
  await writeFile(archive, zip(entries))
  await mkdir(join(dir, 'stage'))
  return unpack(archive, join(dir, 'stage'))
}

const prefix = '青禾.app/Contents/'
const framework = prefix + 'Frameworks/A.framework/'
test('Mac 应用包保留真实资源，允许框架的内部相对链接', async t => {
  const entries = [[prefix + 'Resources/app.asar'], [framework + 'Versions/A/file']]
  if (process.platform !== 'win32') entries.push([framework + 'Versions/Current', 'A', 0o120777])
  const bundle = await extract(t, entries)
  assert.equal(await readFile(join(bundle, 'Contents/Resources/app.asar'), 'utf8'), 'data')
  if (process.platform !== 'win32') {
    assert.equal(await readFile(join(bundle, 'Contents/Frameworks/A.framework/Versions/Current/file'), 'utf8'), 'data')
  }
})

test('Mac 更新拒绝多应用、冲突文件、越界路径、特殊文件与危险链接', async t => {
  for (const entries of [
    [[prefix + 'bad'], ['Other.app/Contents/data']],
    [[prefix + 'same'], [prefix + 'SAME']],
    [[prefix + '../escape']], [['/tmp/escape']], [[prefix + 'x\\bad']],
    [[prefix + 'fifo', '', 0o010644]],
    [[framework + 'A', '../../other', 0o120777]],
    [[framework + 'A', '/tmp', 0o120777]],
    [[prefix + 'Info.plist', 'Contents', 0o120777]],
  ]) await assert.rejects(extract(t, entries))
})

test('Mac 更新要求与当前 CPU 对应的可执行 Mach-O', { skip: process.platform === 'win32' }, async t => {
  const path = join(await fixture(t), 'helper')
  const bytes = Buffer.alloc(16)
  bytes.writeUInt32LE(0xfeedfacf)
  bytes.writeUInt32LE(0x0100000c, 4)
  bytes.writeUInt32LE(2, 12)
  await writeFile(path, bytes, { mode: 0o755 })
  await verifyExecutable(path, 'arm64')
  await assert.rejects(verifyExecutable(path, 'x64'), /架构/)
  bytes.writeUInt32LE(0x01000007, 4)
  await writeFile(path, bytes)
  await verifyExecutable(path, 'x64')
  bytes.writeUInt32LE(6, 12)
  await writeFile(path, bytes)
  await assert.rejects(verifyExecutable(path, 'x64'), /架构/)
})

// Post-build CI: inspect the actual ZIP without installing or opening an app.
if (process.platform === 'darwin' && process.argv[2]?.endsWith('.zip')) {
  test('实际 Mac 发行包可安全展开，应用身份、版本和更新助手与构建架构一致', async t => {
    const bundle = await unpack(process.argv[2], await fixture(t))
    const version = require('../package.json').version
    await inspect(bundle, version)
    const exec = require('node:child_process').execFileSync
    exec('/usr/bin/codesign', ['--verify','--deep','--strict',bundle])
    const details = require('node:child_process').spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], { encoding: 'utf8' })
    assert.equal(details.status, 0)
    assert.match(details.stderr, /^(Signature=adhoc|Authority=Developer ID Application:)/m)
    await assert.rejects(inspect(bundle, version + '.invalid'))
    await verifyExecutable(join(bundle, 'Contents/Resources/QingheUpdate'), process.arch)
  })
}
