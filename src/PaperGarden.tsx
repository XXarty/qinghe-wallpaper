import { useState, type CSSProperties, type PointerEvent } from 'react'
import { COLS, CROPS, NAMES, ROWS, plotInfo, type Farm, type PlotInfo } from './farm/model'
import './paperGarden.css'

type Point = { x: number; y: number }
type GardenProps = {
  farm: Farm
  now: number
  action: (key: string) => void
  hover: (id: string, x: number, y: number) => void
}

// Coordinates measured on the reference painting. Equal distances on the
// ground shorten towards the rear wall. Use the same projection for every
// boundary, root, shadow and hit target.
const W = 850, H = 478
const far = { x: 293, y: 185, width: 280 }
const near = { x: 137, y: 392, width: 561 }
function ground(col: number, row: number) {
  const v = row / ROWS
  const depth = v * far.width / (near.width * (1 - v) + far.width * v)
  const width = far.width + (near.width - far.width) * depth
  return {
    x: far.x + (near.x - far.x) * depth + col * width / COLS,
    y: far.y + (near.y - far.y) * depth,
    step: width / COLS,
  }
}

const pct = (n: number, length: number) => n * 100 / length + '%'
const box = (x: number, y: number, w: number, h: number): CSSProperties =>
  ({ left: pct(x,W), top: pct(y,H), width: pct(w,W), height: pct(h,H) })
const xy = (p: Point) => p.x.toFixed(2) + ',' + p.y.toFixed(2)

// Trace the top of a low earthen bank with small variations in the edges.
// Geometry is static so neither the clock nor pointer movement rebuilds it.
function bed(i: number) {
  const col = i % COLS, row = Math.floor(i / COLS)
  const at = (x: number, y: number) => ground(col + x, row + y)
  const corners = [at(0,0), at(1,0), at(1,1), at(0,1)]
  const x = Math.min(corners[0].x, corners[3].x), y = corners[0].y
  const w = Math.max(corners[1].x, corners[2].x) - x, h = corners[2].y - y
  const clip = corners.map(p => pct(p.x - x,w) + ' ' + pct(p.y - y,h)).join(',')
  const root = at(.5,.56)
  const scale = root.step / 88
  const points = [at(.035,.067), at(.965,.067), at(.965,.929), at(.035,.929)]
  let bank = '', first = ''
  for (let side = 0; side < 4; side++) {
    const a = points[side], b = points[(side + 1) % 4]
    for (let j = 0; j <= 9; j++) {
      const t = .07 + j * .86 / 9
      const n = i * 13 + side * 37 + j * 11
      const p = {
        x: a.x + (b.x - a.x) * t + scale * Math.sin(n * .7) * .91,
        y: a.y + (b.y - a.y) * t + scale * Math.sin(n * 3.6) * .76,
      }
      if (!side && !j) first = xy(p)
      bank += (j ? 'L' : side ? 'Q' + xy(a) + ' ' : 'M') + xy(p)
    }
  }
  bank += 'Q' + xy(points[0]) + ' ' + first + 'Z'
  let marks = ''
  for (let j = 0; j < 12; j++) {
    const p = at(.5 + .37 * Math.sin(j * 3.7 + i), .5 + .31 * Math.cos(j * 12.17 + i))
    marks += 'M' + xy(p) + 'l' + (1 + j % 4) * scale + ' ' + (.35 * Math.sin(j))
  }
  return { i, col, row, x, y, w, h, root, scale, bank, marks, clipPath: 'polygon(' + clip + ')' }
}
const beds = Array.from({length: ROWS * COLS}, (_, i) => bed(i))
const sites = [
  { key: 'home', label: '回书房', style: box(110, 126, 78, 109) },
  { key: 'market', label: '逛河街', style: box(453, 94, 102, 60) },
]

function placement(b: ReturnType<typeof bed>, info: PlotInfo) {
  const big = info.giant.length > 0
  const center = big ? ground(b.col + 1, b.row + 1.12) : b.root
  const tall = info.crop === 'corn' || info.crop === 'jade'
  const scale = (tall ? .62 : .704) + .026 * b.row
  const size = center.step * scale * (big ? 1.92 : 1) * (info.stage === 0 ? 1.32 : 1)
  // Each sprite is 184 px square, with 128 px per world unit and the root at
  // (92,146). Keep that baseline even for sprouts and the shared 2×2 crop.
  const side = size * 184 / 128
  const style: CSSProperties = {
    left: pct(center.x - b.x - side / 2, b.w),
    top: pct(center.y - b.y - size * 146 / 128, b.h),
    width: pct(side, b.w),
    height: pct(side, b.h),
    backgroundPosition: pct(CROPS.indexOf(info.crop), CROPS.length - 1) + ' ' + pct(info.stage,3),
  }
  return { center, size, style }
}

function plotLabel(i: number, info: PlotInfo | null) {
  const number = '第' + (i + 1) + '块田，'
  if (!info) return number + '空地，播种'
  const crop = (info.giant.length ? '硕大' : '') + NAMES[info.crop]
  return number + crop + (info.stage === 3 ? '，采收' : info.watered ? '，已浇水' : '，浇水')
}

export function PaperGarden({farm,now,action,hover}: GardenProps) {
  const [active, setActive] = useState('')
  const [splash, setSplash] = useState(-1)
  const plots = beds.map(b => {
    const info = plotInfo(farm,b.i,now)
    const key = 'plot-' + b.i
    const lit = active === key || info?.giant.some(i => active === 'plot-' + i)
    const sprite = info && (!info.giant.length || info.giant[0] === b.i) ? placement(b,info) : null
    return { b, info, key, lit, sprite }
  })

  function events(key: string, waterIndex = -1) {
    const point = (e: PointerEvent<HTMLButtonElement>) => {
      setActive(key)
      if (e.pointerType !== 'touch') hover(key,e.clientX,e.clientY)
    }
    const leave = () => { setActive(''); hover('',0,0) }
    return {
      id: key,
      onPointerEnter: point, onPointerMove: point, onPointerLeave: leave, onBlur: leave,
      onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
        if (!e.currentTarget.matches(':focus-visible')) return
        const rect = e.currentTarget.getBoundingClientRect()
        setActive(key)
        hover(key,rect.left + rect.width / 2,rect.top + rect.height / 2)
      },
      onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation()
        if (waterIndex >= 0) setSplash(waterIndex)
        action(key)
      },
    }
  }

  return <div className="paper-garden">
    <svg className="pg-earth" viewBox="0 0 850 478" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="pg-bank" x2="0" y2="1">
          <stop stopColor="#ffe2a3" stopOpacity=".22"/>
          <stop offset=".58" stopColor="#bf653b" stopOpacity=".08"/>
          <stop offset="1" stopColor="#713a23" stopOpacity=".23"/>
        </linearGradient>
        <radialGradient id="pg-root">
          <stop stopColor="#381e0f" stopOpacity=".62"/>
          <stop offset=".54" stopColor="#48270c" stopOpacity=".34"/>
          <stop offset="1" stopColor="#50391e" stopOpacity="0"/>
        </radialGradient>
      </defs>
      {plots.map(({b, info, lit, key}) => <g key={key}>
        <path d={b.bank} transform={'translate(0 '+b.scale*2.45+')'} stroke="#5a2b16" strokeOpacity=".46"
          strokeWidth={b.scale * 3.1} fill="#683b25" fillOpacity=".21"/>
        <path d={b.bank} fill="url(#pg-bank)" stroke="#ffdc94" strokeWidth={b.scale * 1.6} strokeOpacity=".55"/>
        <path d={b.bank} stroke="#fff0ce" strokeOpacity=".54" strokeDasharray="4 12 1 4 7 18"
          strokeWidth={b.scale * .94}/>
        <path d={b.bank} fill="#41302a" className="pg-moisture" opacity={info?.watered ? .46 : 0}/>
        <path d={b.marks} stroke={info?.watered ? '#cef1f4' : '#ffe5af'}
          strokeWidth={b.scale * .96} strokeOpacity={info?.watered ? .64 : .4}/>
        <path d={b.bank} fill="#ffe9ab" fillOpacity=".22" stroke="#fff2ab" strokeWidth={b.scale * 1.85}
          className="pg-light" opacity={lit ? 1 : 0}/>
      </g>)}
      {plots.map(({sprite, info, key}) => {
        if (!sprite || !info) return null
        const { center, size } = sprite
        const width = size * [.24, .37, .46, .55][info.stage]
        return <ellipse key={key} cx={center.x + width * .11} cy={center.y + .8} rx={width}
          ry={width * .37} fill="url(#pg-root)"/>
      })}
    </svg>
    {plots.map(({b, info, key, lit, sprite}) =>
      <button key={key} type="button" className="pg-bed" data-active={lit || undefined}
        aria-label={plotLabel(b.i, info)} style={box(b.x,b.y,b.w,b.h)}
        {...events(key, info && !info.watered && info.stage < 3 ? b.i : -1)}>
        <span className="pg-hit" style={{clipPath:b.clipPath}}/>
        {sprite && info && <span key={info.crop + info.stage} aria-hidden="true"
          className={'pg-plant pg-stage-' + info.stage} style={sprite.style}>
          <span className="pg-leaves"/>
          {info.stage === 3 && <span className="pg-gleam"/>}
        </span>}
        {splash === b.i && info?.watered && <span className="pg-shower" aria-hidden="true">
          <i/><i/><i/><i/><i/><i/><i onAnimationEnd={() => setSplash(-1)}/>
        </span>}
      </button>)}
    {sites.map(site => <button key={site.key} type="button" className="pg-site"
      aria-label={site.label} style={site.style} {...events(site.key)}/>)}
  </div>
}
