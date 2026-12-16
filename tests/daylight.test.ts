import test from 'node:test'
import assert from 'node:assert/strict'
import { daylight } from '../src/daylight.ts'

const at=(hour:number,minute=0)=>daylight(new Date(2026,4,3,hour,minute))

test('本地晨昏平滑过渡，深夜及日间稳定',()=>{
  assert.equal(at(0),0)
  assert.equal(at(5),0)
  assert.equal(at(6,15),.5)
  assert.equal(at(7,30),1)
  assert.equal(at(12),1)
  assert.equal(at(17),1)
  assert.equal(at(18,15),.5)
  assert.equal(at(19,30),0)
  assert.equal(at(23,59),0)
})

test('任意相邻分钟不会出现亮度跳变，跨午夜连续',()=>{
  for(let t=0;t<1440;t++){
    const current=at(0,t), next=at(0,t+1)
    assert(current>=0&&current<=1)
    assert(Math.abs(current-next)<.011)
  }
})
