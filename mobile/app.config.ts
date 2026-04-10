import { ConfigContext, ExpoConfig } from "expo/config";
import {
  withGradleProperties,
  withProjectBuildGradle,
} from "@expo/config-plugins";

export default ({ config }: ConfigContext): ExpoConfig => {
  let base: ExpoConfig = {
    ...config,
    name: "OAuth2 Demo — Mobile",
    slug: "mobile",
    version: "1.0.0",
    scheme: "com.democlient.mobile",
    platforms: ["android"],
    android: {
      package: "com.democlient.mobile",
      // Not in @expo/config-types but valid at runtime — allows HTTP to 10.0.2.2 (Keycloak)
      ...({ usesCleartextTraffic: true } as object),
    },
    plugins: ["expo-router", "expo-secure-store", "expo-asset"],
    experiments: {
      typedRoutes: true,
    },
  };

  // ── Kotlin version fix ──────────────────────────────────────────────────
  // expo-modules-core's Compose Compiler 1.5.15 requires Kotlin 1.9.25,
  // but RN 0.76.x libs.versions.toml pins 1.9.24.
  // 1) Set gradle property so buildscript.ext picks it up
  base = withGradleProperties(base, (config) => {
    config.modResults = config.modResults.filter(
      (item) => !(item.type === "property" && item.key === "android.kotlinVersion")
    );
    config.modResults.push({
      type: "property",
      key: "android.kotlinVersion",
      value: "1.9.25",
    });
    return config;
  });

  // 2) Pin kotlin-gradle-plugin classpath version explicitly so the
  //    version catalog (1.9.24) doesn't win
  base = withProjectBuildGradle(base, (config) => {
    if (config.modResults.contents) {
      config.modResults.contents = config.modResults.contents.replace(
        "classpath('org.jetbrains.kotlin:kotlin-gradle-plugin')",
        "classpath('org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.25')"
      );
    }
    return config;
  });

  return base;
};
