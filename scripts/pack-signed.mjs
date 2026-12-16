// Opt-in Developer ID distribution. No credentials or private keys are
// embedded in the builder config, the app, or the unsigned test package.
import { execFileSync, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const keys = ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']

export function signingConfig(env) {
  const missing = keys.filter(key => !env[key]?.trim())
  if (missing.length) throw new Error('缺少 Mac 签名与公证凭据 ' + missing.join(', '))
  if (!/^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID)) throw new Error('APPLE_TEAM_ID 须为十位大写字母或数字')
  return {
    forceCodeSigning: true,
    mac: {
      // Restrict the Developer ID Application search to this exact team.
      identity: '(' + env.APPLE_TEAM_ID + ')', type: 'distribution',
      hardenedRuntime: true, strictVerify: true, notarize: true,
      entitlements: 'build/developer-id.plist',
      entitlementsInherit: 'build/developer-id-inherit.plist',
    },
  }
}

// Check the extracted shipping archive, including its stapled ticket. A
// skipped signing step or lost nested code signature must fail this build.
async function verifyArchive(file, dir, version, team) {
  const { unpack, inspect, verifyExecutable } = require('../desktop/update-mac.cjs')
  const app = await unpack(file, dir)
  await inspect(app, version)
  const resources = join(app, 'Contents/Resources')
  const helper = join(resources, 'QingheUpdate')
  await verifyExecutable(helper, process.arch)
  const native = join(resources, 'app.asar.unpacked/node_modules')
  const addons = (await readdir(native, { recursive: true }))
    .filter(name => basename(name) === 'koffi.node').map(name => join(native, name))
  if (!addons.length) throw new Error('签名包缺少 Koffi 原生组件')
  const requirement = 'anchor apple generic and certificate leaf[subject.OU] = "' + team +
    '" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
  for (const target of [app, helper, join(resources, 'QingheLocation.dylib'), ...addons]) {
    const options = target === app ? ['--deep'] : []
    await run('/usr/bin/codesign', ['--verify', '--strict', ...options, '-R=' + requirement, target])
    const { stderr } = await run('/usr/bin/codesign', ['-dv', '--verbose=4', target])
    if (!/flags=0x[0-9a-f]+\([^)]*\bruntime\b/i.test(stderr)) {
      throw new Error('签名未启用 Hardened Runtime ' + basename(target))
    }
  }
  await run('/usr/bin/xcrun', ['stapler', 'validate', app])
  await run('/usr/sbin/spctl', ['--assess', '--type', 'execute', app])
}

async function pack() {
  const config = signingConfig(process.env)
  if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(process.arch)) {
    throw new Error('Mac 正式签名包须在 Apple 芯片或 Intel Mac 上构建')
  }
  process.chdir(root)
  const env = { ...process.env }
  for (const key of keys) delete env[key]
  execFileSync(process.execPath, ['scripts/compile-location.mjs'], { env, stdio: 'inherit' })
  execFileSync('npm', ['run', 'build'], { env, stdio: 'inherit' })

  const { build, Platform, Arch } = require('electron-builder')
  const { version } = require('../package.json')
  const output = join(root, 'release')
  await mkdir(output, { recursive: true })
  const work = await mkdtemp(join(output, '.signed-'))
  try {
    const files = await build({
      targets: Platform.MAC.createTarget('zip', Arch[process.arch]), publish: 'never',
      config: { ...config, directories: { output: work } },
    })
    const name = 'Qinghe-' + version + '-mac-' + process.arch + '.zip'
    const zip = files.find(file => basename(file) === name)
    if (!zip) throw new Error('未能生成预期的 Mac 发行包')
    const dir = await mkdtemp(join(work, 'check-'))
    await verifyArchive(zip, dir, version, process.env.APPLE_TEAM_ID)
    await rename(zip, join(output, name))
    console.log('已验证开发者签名、运行时保护及公证票据 ' + name)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  pack().catch(error => {
    let message = String(error.message)
    for (const key of keys) if (process.env[key]) message = message.replaceAll(process.env[key], '[已隐藏]')
    console.error(message)
    process.exitCode = 1
  })
}
