import { defineConfig, type UserConfig } from 'tsdown'

const config: UserConfig = defineConfig({
  entry: [
    'src/index.ts',
    'src/extras/index.ts',
    'src/panel-kit.ts',
    'src/review/index.ts',
    'src/collab/index.ts',
  ],
  format: 'esm',
  platform: 'browser',
  dts: true,
  sourcemap: true,
  clean: true,
})

export default config
