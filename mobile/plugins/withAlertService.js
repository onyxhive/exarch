const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

const ALERTS_PROCESS = ":alerts";
const PACKAGE = "dev.zbib.exarch.alerts";
const PERMISSIONS = [
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.RECEIVE_BOOT_COMPLETED",
];
const BACKUP_RULES = "@xml/exarch_backup_rules";
const DATA_EXTRACTION_RULES = "@xml/exarch_data_extraction_rules";
const RESTART_ACTIONS = ["android.intent.action.BOOT_COMPLETED", "android.intent.action.MY_PACKAGE_REPLACED"];

const ALERT_SERVICE = {
  $: {
    "android:name": `${PACKAGE}.AlertService`,
    "android:process": ALERTS_PROCESS,
    "android:exported": "false",
    "android:foregroundServiceType": "remoteMessaging",
  },
};

const ANSWER_RECEIVER = {
  $: { "android:name": `${PACKAGE}.AnswerReceiver`, "android:process": ALERTS_PROCESS, "android:exported": "false" },
};

const RESTART_RECEIVER = {
  $: { "android:name": `${PACKAGE}.RestartReceiver`, "android:process": ALERTS_PROCESS, "android:exported": "true" },
  "intent-filter": [{ action: RESTART_ACTIONS.map((action) => ({ $: { "android:name": action } })) }],
};

function withoutComponent(components, component) {
  return (components ?? []).filter((existing) => existing.$["android:name"] !== component.$["android:name"]);
}

function withAlertComponents(config) {
  return withAndroidManifest(config, (manifestConfig) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifestConfig.modResults);
    application.service = [...withoutComponent(application.service, ALERT_SERVICE), ALERT_SERVICE];
    const receivers = [ANSWER_RECEIVER, RESTART_RECEIVER].reduce(withoutComponent, application.receiver);
    application.receiver = [...receivers, ANSWER_RECEIVER, RESTART_RECEIVER];
    application.$["android:fullBackupContent"] = BACKUP_RULES;
    application.$["android:dataExtractionRules"] = DATA_EXTRACTION_RULES;
    return manifestConfig;
  });
}

module.exports = function withAlertService(config) {
  return withAlertComponents(AndroidConfig.Permissions.withPermissions(config, PERMISSIONS));
};
