/**
 * The circle on the watch face. Its bundle identifier must start with the
 * watch app's.
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = (config) => ({
  type: "watch-widget",
  name: "LiftWatchWidget",
  displayName: "LIFT",
  bundleIdentifier: ".watchkitapp.widget",
  deploymentTarget: "10.0",
  entitlements: {
    "com.apple.security.application-groups": [`group.${config.ios.bundleIdentifier}.watch`],
  },
})
