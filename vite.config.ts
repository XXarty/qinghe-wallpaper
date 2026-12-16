import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Wallpaper hosts open the entry over file://. A single classic script and
// relative URLs also work without a server or cross-origin module requests.
export default defineConfig({
  base:'./',
  plugins:[react(),{
    name:'local-wallpaper',
    apply:'build',
    transformIndexHtml:{
      order:'post',
      handler:html=>html
        .replace(/<script type="module"[^>]*?src="([^"]+)"[^>]*>/g,'<script defer src="$1">')
        .replace(/<link rel="stylesheet" crossorigin /g,'<link rel="stylesheet" ')
    }
  }],
  build:{cssCodeSplit:false,modulePreload:false,rolldownOptions:{output:{format:'iife'}}}
})
