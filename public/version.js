// Single source of the app version. Bump on every build that reaches a preview.
export const APP = Object.freeze({
  name: 'Quest Game',
  version: '0.63.1',
  build: 'b0082',
});

export const displayVersion = `v${APP.version} ${APP.build}`;
