// Single source of the app version. Bump on every build that reaches a preview.
export const APP = Object.freeze({
  name: 'Quest Game',
  version: '0.99.14',
  build: 'b0177',
});

export const displayVersion = `v${APP.version} ${APP.build}`;
