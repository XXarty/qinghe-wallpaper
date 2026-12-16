// Calendar time is local to the device. These soft transitions work offline
// without location permission or a network weather service.
function fade(hour:number,start:number,end:number){
  const x=Math.min(1,Math.max(0,(hour-start)/(end-start)))
  return x*x*(3-2*x)
}
export function daylight(date:Date){
  const hour=date.getHours()+date.getMinutes()/60
  return fade(hour,5,7.5)*(1-fade(hour,17,19.5))
}
