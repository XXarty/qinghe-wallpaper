'use strict'

const api = window.desktopOptions
const byId = id => document.getElementById(id)
const icons = byId('icons')
const switches = ['tint', 'login', 'show']
const pending = new Map()
let state
let writes = Promise.resolve()
let revision = 0
let draft = null
let debounce
let keyboard = false
let closing = false
let error = ''

function note(id, text) {
  const line = byId(id)
  line.textContent = text || ''
  line.hidden = !text
}

function preview(value) {
  icons.value = String(value)
  const percent = icons.value + '%'
  icons.setAttribute('aria-valuetext', percent)
  icons.style.setProperty('--fill', (Number(icons.value) - 10) / 90 * 100 + '%')
  byId('percent').value = percent
  byId('restore-icons').hidden = Number(icons.value) === 100
}

// Preserve a newer drag or click while an earlier native request is in flight.
function displayed(key) {
  return pending.get(key)?.value ?? state[key]
}

function render() {
  const failure = error || state?.error
  byId('error').textContent = failure || ''
  byId('error').parentElement.hidden = !failure
  if (!state) return
  const resetting = pending.has('reset')
  byId('desktop').hidden = byId('reset').hidden = !state.windows
  byId('reset').disabled = closing || resetting
  icons.disabled = byId('restore-icons').disabled = closing || resetting || !state.windows
  if (state.windows) {
    preview(draft ?? displayed('icons'))
    byId('tint-hint').textContent = state.wallpaper
      ? '随昼夜自动换色，退出青禾后恢复。'
      : '壁纸模式下随昼夜换色，退出青禾后恢复。'
    note('icon-note', state.iconNote)
    note('tint-note', state.tintNote)
  }
  note('login-note', state.loginNote || (!state.canLogin ? '当前版本暂不支持登录时启动。' : ''))
  for (const key of switches) {
    const input = byId(key)
    input.checked = displayed(key)
    input.disabled = closing || pending.has(key)
      || (key === 'login' && !state.canLogin)
      || (key === 'tint' && (!state.windows || resetting))
  }
}

function receive(next) {
  revision++
  state = next
  error = ''
  render()
}

async function refresh() {
  const start = ++revision
  try {
    const next = await api.read()
    if (start === revision) receive(next)
  } catch {
    if (start !== revision) return
    error = '暂时无法读取设置，请刷新后重试。'
    render()
  }
}

// Keep writes ordered across the slider, individual switches and the reset
// action. Only send the latest queued value for the same control.
function save(key, value) {
  const task = { value }
  pending.set(key, task)
  render()
  writes = writes.then(async () => {
    if (pending.get(key) !== task) return
    try {
      const result = await api.set(key, value)
      if (pending.get(key) === task) pending.delete(key)
      receive(result)
    } catch {
      if (pending.get(key) === task) pending.delete(key)
      error = '未能保存更改，请刷新设置后重试。'
      render()
    }
  })
}

function flush() {
  clearTimeout(debounce)
  if (draft === null) return
  const value = draft
  draft = null
  if (value !== displayed('icons')) save('icons', value)
}

icons.addEventListener('input', () => {
  draft = Number(icons.value)
  preview(draft)
  clearTimeout(debounce)
  debounce = setTimeout(flush, 120)
})
icons.addEventListener('keydown', () => { keyboard = true })
icons.addEventListener('keyup', () => { keyboard = false; flush() })
icons.addEventListener('change', () => { if (!keyboard) flush() })
icons.addEventListener('blur', () => { keyboard = false; flush() })
window.addEventListener('pointerup', flush)
window.addEventListener('pointercancel', flush)

for (const key of switches) {
  byId(key).addEventListener('change', event => {
    // Updating checked on startup and receiving system changes must never
    // register a login item. This is the only path that writes a switch.
    if (event.isTrusted && !event.target.disabled) save(key, event.target.checked)
    else render()
  })
}

function restore(key, value) {
  clearTimeout(debounce)
  draft = null
  save(key, value)
}
byId('restore-icons').addEventListener('click', () => restore('icons', 100))
byId('reset').addEventListener('click', () => restore('reset', true))
byId('retry').addEventListener('click', refresh)

async function finish() {
  if (closing) return
  flush()
  const saving = pending.size > 0
  closing = true
  render()
  await writes
  if (saving && (error || state?.error)) {
    closing = false
    render()
    return
  }
  try {
    if (api) await api.close()
    else window.close()
  } finally {
    closing = false
    render()
  }
}
byId('close').addEventListener('click', finish)
byId('done').addEventListener('click', finish)
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'w')) {
    event.preventDefault()
    void finish()
  }
})
if (api) {
  const unsubscribe = api.onChange(receive)
  window.addEventListener('pagehide', () => {
    clearTimeout(debounce)
    unsubscribe()
  }, { once: true })
  window.addEventListener('focus', refresh)
}
void refresh()
