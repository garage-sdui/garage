import Module from 'node:module';

// The workspace holds two copies of React, the website's and the phone's, and react-dom would load the wrong one.
// In these tests every "react" is this package's own.
const loader = Module as unknown as { _resolveFilename(request: string, parent: unknown, ...rest: unknown[]): string; _nodeModulePaths(from: string): string[] };
const resolve = loader._resolveFilename;
const here = { id: import.meta.filename, filename: import.meta.filename, paths: loader._nodeModulePaths(import.meta.dirname) };
loader._resolveFilename = (request, parent, ...rest) => resolve.call(loader, request, /^react(\/|$)/.test(request) ? here : parent, ...rest);
