// Single source of the app version. Bump on every build that reaches a preview.
export const APP = Object.freeze({
  name: 'Quest Game',
  version: '0.83.0',
  build: 'b0127',
});

export const displayVersion = `v${APP.version} ${APP.build}`;
