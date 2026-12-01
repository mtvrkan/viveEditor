import { defineConfig, type ViteUserConfig } from 'vitest/config'

const config: ViteUserConfig = defineConfig({
  test: {
    fsModuleCachePath: 'node_modules/.vitest-cache',
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['test/**/*.test.ts'],
          exclude: ['test/**/*.node.test.ts'],
        },
      },
      {
        extends: true,
        test: { name: 'node', environment: 'node', include: ['test/**/*.node.test.ts'] },
      },
    ],
  },
})

export default config
