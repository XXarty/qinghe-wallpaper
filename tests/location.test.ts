import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventTime, manualPlace, regions, restorePlace } from '../src/location.ts'

test('只恢复名称和有效经纬度，坐标按两位小数取整，不保留附加信息',()=>{
  assert.deepEqual(restorePlace({name:' 当前位置 ',lat:-33.868819,lon:151.209296,accuracy:3}),
    {name:'当前位置',lat:-33.87,lon:151.21})
  for (const p of [null,{},'杭州',{name:' ',lat:1,lon:1},{name:'x',lat:null,lon:1},
    {name:'x',lat:NaN,lon:120},{name:'x',lat:'30',lon:120},{name:'x',lat:30,lon:-180.01}]) {
    assert.equal(restorePlace(p),undefined)
  }
})

test('手动经纬度接受负数、零和边界值，范围判断先于舍入',()=>{
  for (const [latitude,longitude] of [[' -90','+180'],['0','0'],['90','-180'],['-.75','.5']]) {
    assert.deepEqual(manualPlace(latitude,longitude),{name:'自定坐标',lat:Number(latitude),lon:Number(longitude)})
  }
  for(const [latitude,longitude] of [['90.001','0'],['0','180.001'],['-','-'],['',''],['.','1'],
    ['3e1','10'],['NaN','10'],['10','0xA'],['10',' - 1']]) {
    assert.equal(manualPlace(latitude,longitude),undefined)
  }
})

test('离线城市各页均可完整放入十二个点按位置，坐标有效且名称唯一',()=>{
  const cities=regions.flatMap(page=>page.cities)
  assert.equal(cities.length,new Set(cities.map(c=>c.name)).size)
  assert.ok(regions.every(page=>page.cities.length>0&&page.cities.length<=12))
  for (const p of cities) assert.deepEqual(restorePlace(p),p)
  assert.deepEqual(cities.find(p=>p.name==='上海'),{name:'上海',lat:31.23,lon:121.47})
})

test('时分按设备本地时间四舍五入，极昼极夜不伪造时刻',()=>{
  assert.equal(eventTime(null),'今日无')
  assert.equal(eventTime(new Date(2026,5,21,4,8,29)),'04:08')
  assert.equal(eventTime(new Date(2026,5,21,4,8,30)),'04:09')
  assert.equal(eventTime(new Date(2026,5,21,23,59,45)),'00:00')
})
