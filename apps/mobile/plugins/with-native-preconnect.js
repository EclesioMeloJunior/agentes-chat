/**
 * Expo config plugin: writes the default API origin into iOS Info.plist (`AgentesApiUrl`) and Android
 * AndroidManifest.xml (`chat.agentes.API_URL`), so the native `app-perf` module can warm DNS, TCP and TLS
 * in the background at process launch before Hermes finishes evaluating the JavaScript bundle.
 */
const { AndroidConfig, withAndroidManifest, withInfoPlist } = require("expo/config-plugins");

const IOS_KEY = "AgentesApiUrl";
const ANDROID_META_NAME = "chat.agentes.API_URL";

function originOf(url) {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function withNativePreconnect(config) {
  const origin = originOf(config.extra?.apiUrl);
  if (!origin) return config;

  config = withInfoPlist(config, (cfg) => {
    cfg.modResults[IOS_KEY] = origin;
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, ANDROID_META_NAME, origin);
    return cfg;
  });

  return config;
}

module.exports = withNativePreconnect;
module.exports.IOS_KEY = IOS_KEY;
module.exports.ANDROID_META_NAME = ANDROID_META_NAME;
module.exports.originOf = originOf;
