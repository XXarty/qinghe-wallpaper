import type { Coordinates } from './daylight.ts'

export type Place = Coordinates & {name:string}

// Keep only city-scale coordinates. Do not persist the browser's raw position,
// altitude, timestamps, or any other data returned by the provider.
export function restorePlace(value:unknown):Place|undefined {
  if (!value || typeof value !== 'object') return
  const { name, lat, lon } = value as Partial<Place>
  if (typeof name !== 'string' || !name.trim() || name.length > 12 || /\p{C}/u.test(name)) return
  if (typeof lat !== 'number' || !(Math.abs(lat) <= 90) ||
      typeof lon !== 'number' || !(Math.abs(lon) <= 180)) return
  return { name:name.trim(), lat:Number(lat.toFixed(2)), lon:Number(lon.toFixed(2)) }
}

export function manualPlace(latitude:string,longitude:string) {
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
  if (!decimal.test(latitude.trim()) || !decimal.test(longitude.trim())) return
  return restorePlace({ name:'自定坐标', lat:Number(latitude), lon:Number(longitude) })
}

export function eventTime(time:Date|null) {
  if (!time) return '今日无'
  const rounded = new Date(Math.round(time.getTime()/60_000)*60_000)
  return [rounded.getHours(),rounded.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':')
}

// Representative city centres in decimal degrees. A manual location also
// works outside these regions and on hosts with no geolocation permission.
function group(region:string,entries:[string,number,number][]) {
  return { region, cities:entries.map(([name,lat,lon])=>({name,lat,lon})) }
}
export const regions = [
  group('江南及周边',[
    ['上海',31.23,121.47],['杭州',30.27,120.16],['苏州',31.30,120.59],['南京',32.06,118.80],
    ['无锡',31.49,120.31],['宁波',29.87,121.55],['绍兴',30.00,120.58],['嘉兴',30.75,120.76],
    ['湖州',30.89,120.09],['扬州',32.39,119.41],['镇江',32.19,119.43],['常州',31.81,119.97],
  ]),
  group('华北、东北及山东',[
    ['北京',39.90,116.41],['天津',39.08,117.20],['石家庄',38.04,114.51],['太原',37.87,112.55],
    ['呼和浩特',40.84,111.75],['沈阳',41.81,123.43],['大连',38.91,121.61],['长春',43.82,125.32],
    ['哈尔滨',45.80,126.53],['济南',36.65,117.12],['青岛',36.07,120.38],['烟台',37.46,121.45],
  ]),
  group('华东与华中',[
    ['合肥',31.82,117.23],['黄山',29.71,118.34],['福州',26.07,119.30],['厦门',24.48,118.09],
    ['泉州',24.87,118.68],['南昌',28.68,115.86],['景德镇',29.27,117.18],['郑州',34.75,113.63],
    ['洛阳',34.62,112.45],['武汉',30.59,114.31],['长沙',28.23,112.94],['温州',27.99,120.70],
  ]),
  group('华南及港澳台',[
    ['广州',23.13,113.26],['深圳',22.54,114.06],['佛山',23.02,113.12],['珠海',22.27,113.58],
    ['东莞',23.02,113.75],['海口',20.04,110.20],['三亚',18.25,109.51],['南宁',22.82,108.37],
    ['桂林',25.27,110.29],['香港',22.32,114.17],['澳门',22.20,113.54],['台北',25.03,121.56],
  ]),
  group('西南与西北',[
    ['成都',30.57,104.07],['重庆',29.56,106.55],['贵阳',26.65,106.63],['昆明',24.88,102.83],
    ['大理',25.61,100.27],['拉萨',29.65,91.14],['西安',34.34,108.94],['兰州',36.06,103.83],
    ['西宁',36.62,101.78],['银川',38.49,106.23],['乌鲁木齐',43.83,87.62],['喀什',39.47,75.99],
  ]),
]
