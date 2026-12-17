const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

const SERVICE_NAME = "com.asterinet.react.bgactions.RNBackgroundActionsTask";
const SERVICE_TYPE = "remoteMessaging";
const PERMISSIONS = [
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.WAKE_LOCK",
];

function withConnectionService(config) {
  return withAndroidManifest(config, (manifestConfig) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifestConfig.modResults);
    const services = application.service ?? [];
    const others = services.filter((service) => service.$["android:name"] !== SERVICE_NAME);
    const service = { $: { "android:name": SERVICE_NAME, "android:foregroundServiceType": SERVICE_TYPE } };
    application.service = [...others, service];
    return manifestConfig;
  });
}

module.exports = function withKeptConnection(config) {
  return withConnectionService(AndroidConfig.Permissions.withPermissions(config, PERMISSIONS));
};
