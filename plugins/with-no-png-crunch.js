/**
 * AAPT2 fails to compile the tiny PNG assets shipped by @react-navigation/elements
 * (clear-icon@1x..4x.png) during release builds, which breaks `expo run:android --variant release`.
 * Disabling the release PNG crunching step keeps precached res/images valid.
 * Implemented as a config plugin so `expo prebuild` cannot overwrite the setting.
 */
const { withGradleProperties } = require('expo/config-plugins');

const KEY = 'android.enablePngCrunchInReleaseBuilds';

module.exports = function withNoPngCrunch(config) {
  return withGradleProperties(config, config => {
    config.modResults = config.modResults.filter(item => !(item.type === 'property' && item.key === KEY));
    config.modResults.push({ type: 'property', key: KEY, value: 'false' });
    return config;
  });
};
