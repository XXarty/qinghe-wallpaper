import test from 'node:test'
import assert from 'node:assert/strict'
import { daylight, sunTimes } from '../src/daylight.ts'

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

function withZone(zone:string,check:()=>void){
  const original=process.env.TZ
  try{
    process.env.TZ=zone
    check()
  }finally{
    if(original===undefined)delete process.env.TZ
    else process.env.TZ=original
  }
}

// US Naval Observatory, Complete Sun and Moon Data for One Day. The expected
// values are published to the nearest minute. Tests do not contact the API.
// https://aa.usno.navy.mil/api/rstt/oneday?date=2026-06-21&coords=31.23,121.47&tz=8
const examples=[
  ['Asia/Shanghai','2026-06-21',31.23,121.47,'04:50','19:01'],
  ['Asia/Shanghai','2026-12-22',31.23,121.47,'06:49','16:56'],
  ['Asia/Shanghai','2026-06-21',30.25,120.17,'04:58','19:04'],
  ['America/New_York','2026-03-08',40.71,-74.01,'07:19','18:55'],
  ['America/New_York','2026-11-01',40.71,-74.01,'06:26','16:52'],
  ['Australia/Sydney','2026-12-22',-33.87,151.21,'05:41','20:06'],
  ['Asia/Kathmandu','2026-03-20',27.72,85.32,'06:08','18:15'],
  ['Pacific/Kiritimati','2026-06-21',1.87,-157.4,'06:24','18:38'],
] as const

test('日出日落符合天文台时刻表，覆盖南北半球、非整点时区、夏令时切换和国际日期线',()=>{
  for(const [zone,date,lat,lon,rise,set] of examples)withZone(zone,()=>{
    const place={lat,lon}
    const times=sunTimes(new Date(date+'T12:00:00'),place)
    for(const [actual,expected] of [[times.rise,rise],[times.set,set]] as const){
      assert.ok(actual)
      const target=new Date(date+'T'+expected+':00')
      assert.ok(Math.abs(+actual-+target)<60_000,zone+' '+date+' '+expected+' '+actual)
      assert.ok(Math.abs(daylight(actual,place)-.3)<.001)
    }
  })
})

test('极昼、极夜和只有一次日出时不编造时刻，日落可早于同一天的日出',()=>{
  withZone('Europe/Oslo',()=>{
    const tromso={lat:69.65,lon:18.96}
    const summer=new Date(2026,5,21,12),winter=new Date(2026,11,22,12)
    for(const d of [summer,winter])assert.deepEqual(sunTimes(d,tromso),{rise:null,set:null})
    assert.equal(daylight(summer,tromso),1)
    assert.ok(daylight(winter,tromso)<.3)
    const may=sunTimes(new Date(2026,4,16),tromso)
    assert.ok(may.rise&&Math.abs(+may.rise-+new Date(2026,4,16,1,32))<60_000)
    assert.equal(may.set,null)
    const shortNight=sunTimes(summer,{lat:65.72,lon:18.96})
    assert.ok(shortNight.set&&shortNight.rise)
    const minutes=(+shortNight.rise-+shortNight.set)/60_000
    assert.ok(minutes>0&&minutes<30)
  })
})

test('太阳高度按同一绝对时刻计算，时区变化不跳光，相同时间不同经度有昼夜差异',()=>{
  const shanghai={lat:31.23,lon:121.47}
  const date=new Date('2026-06-21T04:50:00+08:00')
  const light=daylight(date,shanghai)
  withZone('America/New_York',()=>assert.equal(daylight(date,shanghai),light))
  const noon=new Date('2026-06-21T12:00:00+08:00')
  assert.equal(daylight(noon,shanghai),1)
  assert.equal(daylight(noon,{lat:31.23,lon:-58.53}),0)
  for(let t=+date;t<+date+86_400_000;t+=60_000){
    const a=daylight(new Date(t),shanghai),b=daylight(new Date(t+60_000),shanghai)
    assert.ok(a>=0&&a<=1&&Math.abs(a-b)<.025)
  }
})

test('损坏的坐标只回退到原有时段，不产生虚假日出日落',()=>{
  const date=new Date(2026,2,1,7)
  for(const p of [{lat:NaN,lon:0},{lat:10,lon:181},{lat:-91,lon:18}]){
    assert.equal(daylight(date,p),daylight(date))
    assert.deepEqual(sunTimes(date,p),{rise:null,set:null})
  }
})
