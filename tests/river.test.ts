import { test } from 'node:test'
import assert from 'node:assert/strict'
import { riverRoute } from '../src/river.ts'

for (const [name, garden, edge] of [
  ['window',false,1536],['garden',true,1672],['narrow garden',true,1460]
] as const) {
  test(name + ' ducks complete both bends and swim through the loop boundary', () => {
    const route=riverRoute(garden,edge)
    let previous=route.sample(0)
    let minSide=1,maxSide=-1
    // Include the same tap response across the loop boundary as in the UI.
    for(let i=1;i<=5*(route.duration+4);i++){
      const time=i/5
      const age=Math.min(3.2,Math.max(0,time-route.duration+1))
      const current=route.sample(time,Math.sin(Math.PI*age/3.2)**2)
      for(const key of ['adult','young'] as const){
        const bird=current[key],last=previous[key]
        assert.ok(bird.size>0 && bird.x+57*bird.size<edge)
        assert.ok(bird.y>0 && bird.y<route.height)
        assert.ok(Math.abs(1-Math.hypot(bird.side,bird.toward))<1e-6)
        assert.ok(Math.hypot(bird.x-last.x,bird.y-last.y)<15)
      }
      minSide=Math.min(minSide,current.adult.side)
      maxSide=Math.max(maxSide,current.adult.side)
      previous=current
    }
    assert.ok(minSide<-.5 && maxSide>.5)
    const start=route.sample(0).adult,end=route.sample(route.duration).adult
    assert.ok(Math.hypot(start.x-end.x,start.y-end.y)<.001)
  })
}
