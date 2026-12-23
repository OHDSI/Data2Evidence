export const BUILDS = [
  {
    name: '@d2e/ui',
    dir: 'libs/d2e-ui',
    install: ['ci'],
    scripts: ['build'],
    out: 'dist',
    entry: 'index.js',
  },
  {
    name: 'notebook app',
    dir: 'trex-notebook/plugins/notebook',
    install: ['install'],
  },
  ...['network', 'notebook-plugin', 'strategus', 'studies'].map((name) => ({
    name,
    dir: `trex-notebook/plugins/${name}`,
    install: ['install'],
    scripts: ['build:pkg', 'build'],
    out: 'dist',
    entry: 'index.system.js',
  })),
  {
    name: 'data-quality',
    dir: 'subplugins/data-quality',
    install: ['install'],
    scripts: ['build'],
    out: 'dist',
    entry: 'index.system.js',
  },
  {
    name: 'account',
    dir: 'subplugins/account',
    install: ['install', '--legacy-peer-deps'],
    scripts: ['build'],
    out: 'dist',
    entry: 'index.system.js',
  },
];
