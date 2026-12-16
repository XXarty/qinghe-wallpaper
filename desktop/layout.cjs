'use strict'

// Keep the operating system's reserved work area out of the painting's
// geometry. Only the renderer's controls use the taskbar and Dock insets.
function wallpaperOptions(display, mac) {
  return {
    ...display.bounds, ...(mac ? { type:'desktop' } : { thickFrame:false }),
    frame:false, hasShadow:false, roundedCorners:false, enableLargerThanScreen:true,
    show:false, skipTaskbar:true, focusable:false, fullscreenable:false,
  }
}

function sceneBounds(host, wallpaper) {
  let size
  if (wallpaper?.host === host) {
    // The Windows client size is measured in physical pixels. macOS uses
    // logical points, including the areas under the menu bar and the Dock.
    const { native, display } = wallpaper
    size = native?.contentSize?.(display) ?? display.bounds
  } else {
    size = host.contentView.getBounds()
    if (size.width <= 0 || size.height <= 0) size = host.getContentBounds()
  }
  return {x:0, y:0, width:size.width, height:size.height}
}

module.exports = { wallpaperOptions, sceneBounds }
