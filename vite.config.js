import { defineConfig } from 'vite';
import vue2 from '@vitejs/plugin-vue2';

export default defineConfig({
  plugins: [vue2()],
  resolve: {
    alias: {
      vue: 'vue/dist/vue.esm.js',
    },
  },
  build: {
    lib: {
      entry: 'src/index.js',
      name: 'GvCodeFront',
      formats: ['es', 'cjs', 'umd'],
      fileName: (format) => ({
        es: 'gv-code-front.es.js',
        cjs: 'gv-code-front.cjs',
        umd: 'gv-code-front.umd.js',
      })[format],
    },
    cssCodeSplit: false,
    sourcemap: true,
    rollupOptions: {
      external: ['vue'],
      output: {
        globals: { vue: 'Vue' },
        exports: 'named',
        assetFileNames: (assetInfo) => (assetInfo.name && assetInfo.name.endsWith('.css') ? 'gv-code-front.css' : 'assets/[name][extname]'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
  },
});
