/**
 * Expo config plugin: Android release builds drop the resources nothing uses (Gradle's `shrinkResources`), which
 * libraries bring in bulk: a smaller download and install. Expo's build.gradle reads the switch from
 * gradle.properties (`android.enableShrinkResourcesInReleaseBuilds`); it needs R8 on, which Expo's template already
 * turns on for release builds (`android.enableMinifyInReleaseBuilds`). The pictures the JavaScript bundle loads by
 * name stay: Expo's bundler lists them in a keep file (`res/raw/keep.xml`) when it embeds them.
 */
const { withGradleProperties } = require("expo/config-plugins");

const KEY = "android.enableShrinkResourcesInReleaseBuilds";
const MINIFY = "android.enableMinifyInReleaseBuilds";

/** gradle.properties' entries with resource shrinking on; R8 must be on too, or Gradle refuses the build. */
function withShrinkResources(properties) {
  const minify = properties.find((p) => p.type === "property" && p.key === MINIFY);
  if (minify?.value !== "true") {
    throw new Error(`with-android-shrink-resources: ${MINIFY} isn't "true" in gradle.properties`);
  }
  const rest = properties.filter((p) => !(p.type === "property" && p.key === KEY));
  return [...rest, { type: "property", key: KEY, value: "true" }];
}

module.exports = (config) =>
  withGradleProperties(config, (cfg) => {
    cfg.modResults = withShrinkResources(cfg.modResults);
    return cfg;
  });

module.exports.withShrinkResources = withShrinkResources;
