import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte()],
  server: {
    proxy: {
      // As in nginx.conf: TradeSkillMaster allows no cross-origin requests.
      '^/tsm/(eu|us)\\.csv$': {
        target: 'https://public-data.tradeskillmaster.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/tsm\/(\w+)\.csv$/, '/forever/$1/region/items.csv'),
      },
    },
  },
})
