const test = require('node:test')
const assert = require('node:assert/strict')
const { wallpaperOptions, sceneBounds } = require('./layout.cjs')
const { insets } = require('./pointer.cjs')

const bounds = { x:0, y:0, width:1512, height:982 }
const workArea = { x:68, y:38, width:1444, height:944 }
const display = { bounds, workArea, scaleFactor:2 }
const view = size => ({contentView:{getBounds:()=>size},getContentBounds:()=>workArea})

test('壁纸窗口没有圆角、阴影和 Windows 拖拽边，使用整屏尺寸',()=>{
  for(const mac of [true,false]){
    const options = wallpaperOptions(display,mac)
    for(const [key,value] of Object.entries(bounds))assert.equal(options[key], value)
    assert.equal(options.frame,false)
    assert.equal(options.roundedCorners,false)
    assert.equal(options.hasShadow,false)
    if(mac)assert.equal(options.type,'desktop')
    else assert.equal(options.thickFrame,false)
  }
})

test('Retina 以逻辑点整屏显示，菜单栏与侧边 Dock 只影响界面安全距离',()=>{
  const host=view(workArea)
  const wallpaper={host,display}
  assert.deepEqual(sceneBounds(host,wallpaper),bounds)
  assert.deepEqual(insets(display),{top:38,bottom:0,left:68,right:0})
  const next={ x:0, y:0, width:1920, height:1080 }
  wallpaper.display={bounds:next,scaleFactor:1}
  assert.deepEqual(sceneBounds(host,wallpaper),next)
  host.contentView.getBounds=()=>next
  assert.deepEqual(sceneBounds(host,wallpaper),next)
  wallpaper.display=display
  assert.deepEqual(sceneBounds(host,wallpaper),bounds)
})

test('Windows 图层依据物理显示器补齐小数缩放的尾边，普通窗口只填充客户区',()=>{
  const host=view({x:0,y:0,width:1092,height:614})
  const scaled={bounds:{width:1092,height:614},scaleFactor:1.25}
  const native={contentSize:d=>({width:Math.ceil(1366/d.scaleFactor),height:Math.ceil(768/d.scaleFactor)})}
  const wallpaper={host,display:scaled,native}
  assert.deepEqual(sceneBounds(host,wallpaper),{x:0,y:0,width:1093,height:615})
  assert.deepEqual(sceneBounds(host,null),{x:0,y:0,width:1092,height:614})
  assert.deepEqual(sceneBounds(view({width:0,height:0}),wallpaper),{x:0,y:0,width:1444,height:944})
})
