const { withAndroidManifest } = require("@expo/config-plugins");

const REQUIRED_PERMISSIONS = [
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.CHANGE_WIFI_MULTICAST_STATE",
];

module.exports = function withDlna(config) {
  return withAndroidManifest(config, (configWithManifest) => {
    const manifest = configWithManifest.modResults.manifest;
    const permissions = manifest["uses-permission"] || [];
    const existing = new Set(
      permissions
        .map((permission) => permission?.$?.["android:name"])
        .filter(Boolean),
    );

    for (const permission of REQUIRED_PERMISSIONS) {
      if (!existing.has(permission)) {
        permissions.push({ $: { "android:name": permission } });
      }
    }

    manifest["uses-permission"] = permissions;
    return configWithManifest;
  });
};
