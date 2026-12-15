const SCRIPTS_THAT_CAN_CHANGE_NATIVE_CODE = [
  "preinstall",
  "install",
  "postinstall",
  "prepare",
  "eas-build-pre-install",
  "eas-build-post-install",
];

function nativeScriptsIn(serializedScripts) {
  const scripts = JSON.parse(serializedScripts);
  const entries = SCRIPTS_THAT_CAN_CHANGE_NATIVE_CODE.map((name) => [name, scripts[name]]);
  return JSON.stringify(Object.fromEntries(entries.filter(([, script]) => script !== undefined)));
}

module.exports = {
  fileHookTransform: (source, chunk) =>
    source.type === "contents" && source.id === "packageJson:scripts" && chunk
      ? nativeScriptsIn(chunk.toString())
      : chunk,
};
