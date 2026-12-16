'use strict'

// Translate only a complete down/up sequence over confirmed empty desktop.
// Never suppress, redirect, or synthesize input in the operating system.
function makeGesture(send) {
  let previous = null, start = null
  return (point, time) => {
    if (!point) {
      if (previous) send({ kind: 'leave', x: 0, y: 0 })
      previous = start = null
      return
    }
    const { x, y, down } = point
    if (!previous || x !== previous.x || y !== previous.y) send({kind:'move', x, y})
    if (down && previous && !previous.down) start = { x, y, time }
    if (start && (Math.hypot(x-start.x,y-start.y)>4 || time-start.time>700)) start = null
    if (!down && start) {
      send({kind:'click', x, y})
      start = null
    }
    previous = point
  }
}

function toLocal(hit, display, windows) {
  if (!hit) return null
  const scale = windows ? display.scaleFactor : 1
  const { bounds } = display
  const x = Math.floor(hit.x / scale) - bounds.x
  const y = Math.floor(hit.y / scale) - bounds.y
  if (!(x >= 0 && y >= 0 && x < bounds.width && y < bounds.height)) return null
  return {x, y, down: hit.down}
}

function insets({bounds:b,workArea:w}) {
  return {
    top: Math.max(0,w.y-b.y), bottom: Math.max(0,b.y+b.height-w.y-w.height),
    left: Math.max(0,w.x-b.x), right: Math.max(0,b.x+b.width-w.x-w.width)
  }
}

function desktopInput(host, display, send, changed) {
  const koffi = require('koffi')
  const windows = process.platform === 'win32'
  const hit = windows ? require('./win-hit.cjs').createWinHit(koffi)
    : require('./mac-hit.cjs').createMacHit(koffi,host)
  const sample = makeGesture(send)
  let ready = hit.ready?.() ?? true
  let id, paused = true, closed = false, activeUntil = 0, nextStatus = 0
  function check() {
    if (closed || paused || host.isDestroyed()) return
    let point = null
    const now = performance.now()
    try {
      // hit() still checks permission on every sample. Refresh only the
      // tray status at a slower cadence, especially on macOS.
      const available = now >= nextStatus ? hit.ready?.() ?? true : ready
      if (now >= nextStatus) nextStatus = now + 2000
      if (ready !== available) {
        ready = available
        changed()
      }
      if (ready) point = toLocal(hit(),display,windows)
    } catch { point = null }
    sample(point, performance.now())
    if (point) activeUntil = now + 320
    if (!closed && !paused) id = setTimeout(check, !ready ? 5000 : now < activeUntil ? 32 : 125)
  }
  return {
    get ready(){return ready},
    pause(value) {
      if (paused === value || closed) return
      paused = value
      clearTimeout(id)
      if (paused) sample(null,0)
      else id = setTimeout(check,0)
    },
    resize(next) { sample(null,0);display = next },
    stop() {
      closed = true
      clearTimeout(id)
      sample(null,0)
      hit.dispose?.()
    },
  }
}
module.exports = { desktopInput, makeGesture, toLocal, insets }
