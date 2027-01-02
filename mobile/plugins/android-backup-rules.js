// Android Auto Backup and device transfer copy only shared preferences.
//
// Without these rules Android also copies the workout database and the stored
// sign-in and device id. Two phones would then share one device id, and the
// sync Worker could take one phone's push for the other's.

const fs = require("fs")
const path = require("path")
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins")

// SecureStore holds what older builds saved through expo-secure-store.
const RULES = `<include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>`

const FILES = {
  // Android 11 and lower.
  lift_backup_rules: `<full-backup-content>
    ${RULES}
</full-backup-content>`,
  // Android 12 and higher.
  lift_data_extraction_rules: `<data-extraction-rules>
  <cloud-backup>
    ${RULES}
  </cloud-backup>
  <device-transfer>
    ${RULES}
  </device-transfer>
</data-extraction-rules>`,
}

module.exports = function withAndroidBackupRules(config) {
  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults)
    app.$["android:fullBackupContent"] = "@xml/lift_backup_rules"
    app.$["android:dataExtractionRules"] = "@xml/lift_data_extraction_rules"
    return c
  })
  return withDangerousMod(config, [
    "android",
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, "app/src/main/res/xml")
      fs.mkdirSync(dir, { recursive: true })
      for (const [name, body] of Object.entries(FILES)) {
        fs.writeFileSync(path.join(dir, `${name}.xml`), `<?xml version="1.0" encoding="utf-8"?>\n${body}\n`)
      }
      return c
    },
  ])
}
