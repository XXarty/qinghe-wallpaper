// Distances use the coordinates of the two original paintings. Measure depth
// on the water plane before projecting it back into the picture.
export type Bird = { x:number, y:number, size:number, side:number, toward:number }
const TAU = 2 * Math.PI
const N = 160

export function riverRoute(garden:boolean, visibleRight=1672) {
  const width = garden ? 1672 : 1536
  const height = garden ? 941 : 1024
  const left = garden ? 1284 : 798
  const right = garden ? Math.min(1592,Math.max(1400,visibleRight-60)) : 1250
  const depth = garden ? 1.75 : 2.35
  const duration = garden ? 35 : 42

  // Round the two bends so each bird can turn through a front/back view
  // without coming to a standstill or pivoting abruptly on the spot.
  function path(i:number) {
    const a=TAU*i/N, s=Math.sin(a), c=Math.cos(a)
    const u=(1+s*(1+.17*c*c))*.5
    const x=left+(right-left)*u
    const y=garden
      ? 345+.55*(x-left)+(21+28*u)*c*(1+.28*s*s)
      : 700-62*u+46*c*(1+.23*s*s)
    return {x,y}
  }
  const points=Array.from({length:N+1},(_,i)=>path(i))
  const lengths=[0]
  for(let i=1;i<=N;i++){
    const p=points[i], q=points[i-1]
    lengths.push(lengths[i-1]+Math.hypot(p.x-q.x,(p.y-q.y)*depth))
  }
  const length=lengths[N]
  // Arc-length sampling keeps paddling speed steady even on narrow screens.
  function at(distance:number) {
    const d=(distance % length+length)%length
    let i=0, end=N
    while(end-i>1){
      const mid=(i+end)>>1
      if(lengths[mid]<=d)i=mid
      else end=mid
    }
    const f=(d-lengths[i])/(lengths[i+1]-lengths[i])
    const a=points[i], b=points[i+1]
    return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f}
  }
  function pose(d:number):Bird{
    const p=at(d), a=at(d-10), b=at(d+10)
    const dx=b.x-a.x, dy=(b.y-a.y)*depth
    const speed=Math.hypot(dx,dy)
    const size=garden ? .43+(p.y-320)*.00176 : 1.04+(p.y-610)*.00168
    return {...p,size,side:dx/speed,toward:dy/speed}
  }
  function sample(t:number, rush=0) {
    const phase=t/duration*TAU
    const d=length*((garden ? .36 : .09)+(phase+.056*Math.sin(phase*3))/TAU)
    const adult=pose(d)
    // The little one follows the same route, closing some of the gap on tap.
    // It does not instantly mirror its parent at either end of the canal.
    const gap=adult.size*(86+6*Math.sin(t*1.45)+4*Math.cos(2.6*t)-13*rush)
    const young=pose(d-gap)
    young.y+=young.size*(4+2*Math.sin(2.1*t))
    young.size*=.51
    return {adult,young}
  }
  return {width,height,duration,sample}
}
