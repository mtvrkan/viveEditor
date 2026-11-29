import { fileURLToPath } from 'node:url'
import { defineConfig, type ViteUserConfig } from 'vitest/config'

const config: ViteUserConfig = defineConfig({
  resolve: {
    alias: {
      '@viveeditor/collab-server': fileURLToPath(new URL('./src/index.ts', import.meta.url)),
    },
  },
  test: {
    fsModuleCachePath: 'node_modules/.vitest-cache',
    environment: 'node',
    projects: [
      {
        extends: true,
        test: { name: 'in-process', include: ['test/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'workers',
          include: ['test/server.test.ts', 'test/workers.test.ts'],
          env: { COLLAB_WORKERS: '1' },
          globalSetup: ['test/build-dist.ts'],
        },
      },
    ],
  },
})

export default config
