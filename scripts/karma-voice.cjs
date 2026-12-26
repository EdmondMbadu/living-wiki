// Headless tests have no physical click to start Web Audio or the playback controls.
module.exports = config => config.set({
  basePath: '..',
  frameworks: ['jasmine'],
  plugins: [require('karma-jasmine'), require('karma-chrome-launcher')],
  browsers: ['ChromeHeadlessAudio'],
  customLaunchers: {
    ChromeHeadlessAudio: { base: 'ChromeHeadless', flags: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] },
  },
});
