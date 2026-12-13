// Single source of the app version. Bump on every build that reaches a preview.
export const APP = Object.freeze({
  name: 'Quest Game',
  version: '0.87.4',
  build: 'b0137',
});

export const displayVersion = `v${APP.version} ${APP.build}`;
