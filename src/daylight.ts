export type Coordinates={lat:number,lon:number}
const rad=Math.PI/180, hour=3_600_000, day=24*hour
// At a level horizon, the Sun's radius and standard atmospheric refraction
// put its centre about 50 arcminutes below the horizon at first/last contact.
const horizon=-.833

function valid(p:Coordinates|undefined):p is Coordinates {
  return !!p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
    Number.isFinite(p.lon) && Math.abs(p.lon)<=180
}

// NOAA solar calculator (Meeus). Angles below are in radians. Longitude is
// positive eastward and UTC milliseconds identify the instant, even across DST.
// https://gml.noaa.gov/grad/solcalc/calcdetails.html
function elevation(time:number,{lat,lon}:Coordinates){
  const t=(time/day-10957.5)/36525 // Julian centuries since J2000.0
  const mean=rad*(280.46646+t*(36000.76983+.0003032*t))
  const anomaly=rad*(357.52911+t*(35999.05029-.0001537*t))
  const e=.016708634-t*(.000042037+.0000001267*t)
  const centre=rad*((1.914602-t*(.004817+.000014*t))*Math.sin(anomaly)
    +(.019993-.000101*t)*Math.sin(2*anomaly)+.000289*Math.sin(3*anomaly))
  const omega=rad*(125.04-1934.136*t)
  const longitude=mean+centre-rad*(.00569+.00478*Math.sin(omega))
  const tilt=rad*(23.439291-t*(.01300417+t*(.000000164-.000000504*t))+.00256*Math.cos(omega))
  const declination=Math.asin(Math.sin(tilt)*Math.sin(longitude))
  const y=Math.tan(tilt/2)**2
  const equation=y*Math.sin(2*mean)-2*e*Math.sin(anomaly)
    +4*e*y*Math.sin(anomaly)*Math.cos(2*mean)
    -.5*y*y*Math.sin(4*mean)-1.25*e*e*Math.sin(2*anomaly)
  const angle=2*Math.PI*((time%day)/day-.5)+lon*rad+equation
  const sine=Math.sin(lat*rad)*Math.sin(declination)
    +Math.cos(lat*rad)*Math.cos(declination)*Math.cos(angle)
  return Math.asin(Math.max(-1,Math.min(1,sine)))/rad
}

function fade(value:number,start:number,end:number){
  const x=Math.min(1,Math.max(0,(value-start)/(end-start)))
  return x*x*(3-2*x)
}

export function daylight(date:Date,place?:Coordinates){
  // This smoothstep crosses the clock's 0.3 sun/moon boundary at -0.833°.
  if(valid(place))return fade(elevation(date.getTime(),place),-6.5,9.1)
  // Retain the local clock schedule until a location is supplied.
  const hour=date.getHours()+date.getMinutes()/60
  return fade(hour,5,7.5)*(1-fade(hour,17,19.5))
}

// Find both events within the device's civil day, which can be 23 or 25
// hours long. Twilight may occur even when there is no sunrise or sunset.
export function sunTimes(date:Date,place:Coordinates):{rise:Date|null,set:Date|null}{
  const result={rise:null as Date|null,set:null as Date|null}
  if(!valid(place)||!Number.isFinite(date.getTime()))return result
  const start=new Date(date.getFullYear(),date.getMonth(),date.getDate()).getTime()
  const end=new Date(date.getFullYear(),date.getMonth(),date.getDate()+1).getTime()
  const above=(time:number)=>elevation(time,place)>=horizon

  // Split at each solar maximum/minimum. A high-latitude day or night can
  // last less than one sample interval. Interpolate the three points around
  // each extremum so we still bracket both crossings on those days.
  const bounds=[start]
  let prev=elevation(start-hour,place),current=elevation(start,place)
  for(let t=start;t<end+hour;t+=hour){
    const next=elevation(t+hour,place)
    if((current>prev&&current>=next)||(current<prev&&current<=next)){
      const turn=t+hour*(prev-next)/(2*(prev+next-2*current))
      if(turn>start&&turn<end)bounds.push(turn)
    }
    prev=current
    current=next
  }
  bounds.push(end)
  for(let i=1;i<bounds.length;i++){
    let low=bounds[i-1],high=bounds[i]
    const wasUp=above(low)
    if(wasUp===above(high))continue
    while(high-low>1000){
      const mid=(low+high)/2
      if(above(mid)===wasUp)low=mid
      else high=mid
    }
    result[wasUp?'set':'rise']??=new Date((low+high)/2)
  }
  return result
}
