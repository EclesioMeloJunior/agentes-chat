/**
 * Expo config plugin: what Android draws itself takes the app's ink, in both themes. The template's theme leaves its
 * accent unset, so a field's cursor and selection handles, a system dialog's buttons and any control the system draws
 * came in AppCompat's teal, a color the app has nowhere else. The system's translucent strip over the bottom of the
 * screen on phones with three-button navigation is off too: the app draws edge to edge and its tab bar paints its own
 * surface there (Android 10+, `enforceNavigationBarContrast`).
 */
const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require("expo/config-plugins");

/** The app's ink (`src/ui/palette.ts`: the light theme's and the dark tokens' `ink`). */
const INK = { light: "#000000", dark: "#efefec" };
const COLOR = "appInk";

/** The theme's items: the accent and the controls' active color, and the bar's contrast strip off. */
const THEME_ITEMS = [
  { name: "colorAccent", value: `@color/${COLOR}` },
  { name: "colorControlActivated", value: `@color/${COLOR}` },
  { name: "android:enforceNavigationBarContrast", value: "false", targetApi: "29" },
];

/** The app theme's styles with these items set (any earlier value of theirs replaced). */
function withThemeItems(styles) {
  const parent = AndroidConfig.Styles.getAppThemeGroup();
  return THEME_ITEMS.reduce(
    (xml, item) => AndroidConfig.Styles.assignStylesValue(xml, { add: true, parent, ...item }),
    styles,
  );
}

const withInk = (value) => (cfg) => {
  cfg.modResults = AndroidConfig.Colors.assignColorValue(cfg.modResults, { name: COLOR, value });
  return cfg;
};

module.exports = (config) => {
  let out = withAndroidColors(config, withInk(INK.light));
  out = withAndroidColorsNight(out, withInk(INK.dark));
  return withAndroidStyles(out, (cfg) => {
    cfg.modResults = withThemeItems(cfg.modResults);
    return cfg;
  });
};

module.exports.INK = INK;
module.exports.THEME_ITEMS = THEME_ITEMS;
module.exports.withThemeItems = withThemeItems;
