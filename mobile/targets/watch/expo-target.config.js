/**
 * The Apple Watch app. @bacons/apple-targets turns this folder into an Xcode
 * target on every `expo prebuild`. It talks to the iPhone app through
 * mobile/modules/watch-link and shares one App Group with its watch face
 * circle (mobile/targets/watch-widget).
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = (config) => ({
  type: "watch",
  name: "LiftWatch",
  displayName: "LIFT",
  bundleIdentifier: ".watchkitapp",
  deploymentTarget: "10.0",
  icon: "../../assets/icon.png",
  frameworks: ["SwiftUI", "WatchConnectivity", "WidgetKit", "UserNotifications"],
  entitlements: {
    // WatchShared.swift builds the same name from the bundle identifier.
    "com.apple.security.application-groups": [`group.${config.ios.bundleIdentifier}.watch`],
  },
})
