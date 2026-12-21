// Expo's Metro setup finds the pnpm workspace by itself. One thing is added: React, React Native
// and react-native-svg always come from this app, so shared packages never load a second copy.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
const single = ['react', 'react-dom', 'react-native', 'react-native-web'];
const fromApp = (name) => path.dirname(require.resolve(`${name}/package.json`, { paths: [__dirname] }));
const roots = Object.fromEntries(single.map((name) => [name, fromApp(name)]));

const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const name = single.find((pkg) => moduleName === pkg || moduleName.startsWith(`${pkg}/`));
  const ctx = name ? { ...context, originModulePath: path.join(__dirname, 'index.ts') } : context;
  return (resolveRequest ?? context.resolveRequest)(ctx, moduleName, platform);
};
config.resolver.extraNodeModules = { ...config.resolver.extraNodeModules, ...roots };

module.exports = config;
