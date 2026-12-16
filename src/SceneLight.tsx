import { memo } from 'react'

// Each set of paths is in the coordinate system of its own painting. Their
// projection, cropping and occlusion therefore stay in sync with the artwork.
const maps = {
  bank: {
    size:[1536,1024], horizon:322, moon:[652,115,14],
    sky:'M0 0H1536V318L1455 312L1393 309L1330 302L1295 312L1238 313L1153 324L1004 284L858 290L737 286L587 198L574 185L577 161Q550 186 413 166L0 106Z',
    houses:'M0 110L384 159Q548 188 579 161L577 191L749 297L717 302L711 364L850 391L875 339L940 305L1106 373L1091 381L1091 479L952 498L697 519L333 540L0 563Z',
    water:'M0 675L415 631L455 642L647 620L649 602L935 553L1112 508L1211 486L1214 455L1236 455Q1288 400 1333 455L1378 455L1536 474V705L197 960L0 996Z',
    windows:[[133,299,70,97,5,7],[1052,386,15,36,3,5]],
    lamps:[[424,419,162,193],[164,350,124,123],[1059,405,57,55]],
    reflection:[[420,700,120,142],[1071,524,38,72]],
  },
  garden: {
    size:[1672,941], horizon:162, moon:[888,51,14],
    sky:'M0 0H1672V90L1605 70L1544 82L1498 67L1444 58L1406 64L1350 83L1301 102L1256 90L1188 113L1144 120L1072 101L1029 89L1001 96L975 108L938 119L882 110L820 126L765 143L719 131L636 152L479 170L169 80L0 105Z',
    houses:'M0 135L184 83L343 119L496 186L468 207L468 405L413 455L300 471L0 601Z M749 210L846 172L891 211L879 254L785 264Z M972 156L1031 147L1056 169L1043 205L995 206Z M1037 181L1106 167L1140 201L1103 251L1053 255Z M1330 204L1400 150L1427 163L1510 128L1581 135L1672 180V355L1418 281Z',
    water:'M1205 323L1203 310Q1204 270 1253 265L1300 253Q1333 265 1334 321L1386 329L1431 354L1519 379L1534 404L1600 414L1672 433V941H1562L1452 716L1446 669L1507 655L1498 626L1482 618L1483 596L1458 589L1449 561L1423 559L1411 525L1396 505L1369 471L1311 423Z',
    windows:[[374,262,24,60,3,6],[405,258,22,59,3,6],[1466,217,14,26,3,5],[1543,238,22,33,3,5],[1639,257,15,30,3,4]],
    lamps:[[261,363,184,221],[405,283,133,143],[976,247,101,60],[1470,225,64,74],[1610,263,104,93]],
    reflection:[[1480,399,35,57],[1584,465,52,105]],
  },
  lane: {
    size:[1672,941], horizon:322, moon:[1120,124,24],
    sky:'M0 0H1672V273L1497 255L1314 290L1250 283L1194 277L1163 276L1109 297L1059 309L1007 313L964 304L933 310L895 302L853 327L752 345L602 290L476 224L277 115L0 35Z',
    houses:'M0 34L241 102L377 186L506 236L549 270L580 289L624 279L760 365L861 432L858 489L790 507L736 538L531 576L462 638L309 711L0 806Z M1326 386L1421 309L1510 320L1555 295L1672 279V510L1347 495L1341 401Z',
    water:'M925 546L1014 539L1018 501L1103 510L1179 521L1188 539L1294 533L1319 555L1382 580L1459 583L1504 592L1672 622V941H751L789 836L848 704Z',
    windows:[[87,288,56,112,4,8],[1363,420,12,30,3,5],[1630,397,18,36,3,5]],
    lamps:[[112,345,130,148],[380,479,224,239],[680,401,103,101],[663,491,143,121],[1403,447,86,85],[1610,411,108,101]],
    reflection:[[971,556,42,115],[1426,601,44,149],[1611,640,56,165]],
  },
}

type Scene=keyof typeof maps

function WindowGlow({values:[x,y,w,h,cols,rows]}:{values:number[]}) {
  const dx=w/cols, dy=h/rows
  return <g fill="#ffdf96">
    {Array.from({length:cols*rows},(_,i)=>
      <rect key={i} x={x+(i%cols+.12)*dx} y={y+(Math.floor(i/cols)+.11)*dy}
        width={dx*.76} height={dy*.78} opacity={.52+.16*Math.sin(7*i)} rx={.12*dx}/>)}
  </g>
}

function Reflection({values:[x,y,w,h]}:{values:number[]}) {
  return <g>
    <ellipse cx={x} cy={y+h*.36} rx={w} ry={h} fill="url(#qh-warm)" opacity=".30"/>
    {Array.from({length:24},(_,i)=>{
      const px=x+Math.sin(i*5.3)*w*.32, py=y+h*(i/24)**1.4
      const radius=w*(.115+.10*Math.cos(i*2.4))
      return <path key={i} d={`M${px-radius} ${py}q${radius} -2 ${2*radius} 0q${-radius} 2.5 ${-2*radius} 0`}
        fill="#ffdf95" opacity={.72*(1-i/24)}/>
    })}
  </g>
}

export const SceneLight=memo(function SceneLight({scene,light}:{scene:Scene,light:number}){
  if(light>=1)return null
  const {size:[w,h],horizon,sky,houses,water,windows,lamps,reflection,moon:[mx,my,r]}=maps[scene]
  const night=1-light, dusk=4*light*night
  const frame=`M0 0H${w}V${h}H0Z`
  // The cold sky darkens first. Pale plaster keeps its reflected light,
  // and lamps come on as the sun reaches the horizon.
  const lit=Math.max(0,1-light/.58)
  return <svg className="scene-light" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="qh-air" x2="0" y2="1">
        <stop stopColor="#0b1e4b" stopOpacity=".87"/>
        <stop offset=".65" stopColor="#305481" stopOpacity=".72"/>
        <stop offset="1" stopColor="#946e88" stopOpacity=".44"/>
      </linearGradient>
      <linearGradient id="qh-sunset" x2="0" y2="1">
        <stop stopColor="#7166a0" stopOpacity=".30"/>
        <stop offset=".69" stopColor="#ed9289" stopOpacity=".83"/>
        <stop offset="1" stopColor="#ffd48a" stopOpacity=".94"/>
      </linearGradient>
      <linearGradient id="qh-roofs" x2=".18" y2="1">
        <stop stopColor="#0c1b40" stopOpacity=".23"/>
        <stop offset=".68" stopColor="#583e52" stopOpacity=".06"/>
        <stop offset="1" stopColor="#ac6531" stopOpacity=".08"/>
      </linearGradient>
      <linearGradient id="qh-river" x2=".15" y2="1">
        <stop stopColor="#0c274e" stopOpacity=".48"/>
        <stop offset=".48" stopColor="#082d46" stopOpacity=".34"/>
        <stop offset="1" stopColor="#0e2848" stopOpacity=".44"/>
      </linearGradient>
      <linearGradient id="qh-earth" x2="0" y2="1">
        <stop stopColor="#0d2146" stopOpacity=".63"/>
        <stop offset=".32" stopColor="#132c4d" stopOpacity=".56"/>
        <stop offset="1" stopColor="#1c294b" stopOpacity=".43"/>
      </linearGradient>
      <radialGradient id="qh-warm">
        <stop stopColor="#fff4b3" stopOpacity=".93"/>
        <stop offset=".38" stopColor="#ffb441" stopOpacity=".70"/>
        <stop offset="1" stopColor="#f58944" stopOpacity="0"/>
      </radialGradient>
      <radialGradient id="qh-halo">
        <stop stopColor="#f7f2cc" stopOpacity=".44"/>
        <stop offset="1" stopColor="#bde7ff" stopOpacity="0"/>
      </radialGradient>
      <clipPath id="qh-sky"><path d={sky}/></clipPath>
      <clipPath id="qh-water"><path d={water}/></clipPath>
      {/* Use the blue channel of the existing wash to hold tree silhouettes
          in front of the sky. Restrict the filter to the narrow skyline. */}
      <filter id="qh-leaves" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
        <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 5 0 -3.6"/>
      </filter>
      <mask id="qh-sky-paper" maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={horizon+30} style={{maskType:'alpha'}}>
        <image href={'./art/'+scene+'.webp'} width={w} height={h} preserveAspectRatio="none" filter="url(#qh-leaves)"/>
      </mask>
    </defs>
    <g data-light="ground" opacity={night**1.16}>
      <path d={frame} fill="url(#qh-earth)"/>
    </g>
    <g data-light="sky" clipPath="url(#qh-sky)" mask="url(#qh-sky-paper)">
      <path d={sky} fill="url(#qh-air)" opacity={night**.75}/>
      <path d={sky} fill="url(#qh-sunset)" opacity={dusk*.78}/>
      <g opacity={lit**2}>
        <circle cx={mx} cy={my} r={r*3.5} fill="url(#qh-halo)"/>
        <path d={`M${mx+r*.44} ${my-r*.9}a${r} ${r} 0 1 0 ${r*.5} ${r*1.27}a${r*.84} ${r*.84} 0 0 1 ${-r*.5} ${-r*1.27}`} fill="#fff6cd"/>
        {Array.from({length:63},(_,i)=><circle key={i} cx={(i*701.17)%w} cy={(i*79.63)%horizon}
          r={.65+i%4*.4} opacity={.3+.12*(i%5)} fill="#fffbdb"/>)}
      </g>
    </g>
    <g data-light="buildings" opacity={night**1.65}>
      <path d={houses} fill="url(#qh-roofs)"/>
    </g>
    <path d={houses} fill="#ee9647" opacity={dusk*.11}/>
    <g data-light="river" clipPath="url(#qh-water)">
      <path d={water} fill="url(#qh-river)" opacity={night**.91}/>
      <path d={water} fill="#fa9577" opacity={dusk*.22}/>
      <g opacity={lit}>{reflection.map((v,i)=><Reflection key={i} values={v}/>)}</g>
    </g>
    <g data-light="lamps" opacity={lit}>
      {lamps.map(([cx,cy,rx,ry],i)=><ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} fill="url(#qh-warm)" opacity=".52"/>)}
      {windows.map((v,i)=><WindowGlow key={i} values={v}/>)}
      {scene==='lane'&&<ellipse cx="679" cy="400" rx="18" ry="13" fill="#ffbf56" opacity=".47"/>}
    </g>
  </svg>
})
