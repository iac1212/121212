import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv, Plugin} from 'vite';

// Remove type="module" from dist/index.html and move script to body
function fixHtmlForIife(): Plugin {
  return {
    name: 'fix-html-for-iife',
    transformIndexHtml(html: string) {
      return html
        .replace(/<script type="module" crossorigin src="(.*?)"><\/script>/, '')
        .replace(
          '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>',
          '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js" onerror="console.warn(\'CrazyGames SDK load failed\')"></script>'
        )
        .replace('</body>', '<script src="./assets/index.js"></script>\n  </body>');
    },
  };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: './',
    plugins: [react(), tailwindcss(), fixHtmlForIife()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          format: 'iife',
          entryFileNames: 'assets/index.js',
          chunkFileNames: 'assets/[name].js',
          assetFileNames: 'assets/[name].[ext]',
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: {
        ignored: ['**/game.db', '**/game.db-journal']
      }
    },
  };
});
