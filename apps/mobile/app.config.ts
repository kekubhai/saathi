import type { ExpoConfig } from "expo/config";
const config: ExpoConfig = {
  name: process.env.APP_NAME || "Saathi",
  slug: "saathi",
  scheme: "saathi",
  version: "0.1.0",
  icon: "./assets/mark.png",
  userInterfaceStyle: "automatic",
  orientation: "portrait",
  android: {
    package: "dev.saathi.assistant",
    versionCode: 2,
    allowBackup: false,
    permissions: [
      "RECORD_AUDIO",
      "POST_NOTIFICATIONS",
      "RECEIVE_BOOT_COMPLETED",
      "com.android.alarm.permission.SET_ALARM",
    ],
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    [
      "expo-splash-screen",
      {
        backgroundColor: "#176B52",
        image: "./assets/mark.png",
        imageWidth: 160,
      },
    ],
    "./plugins/android.js",
  ],
};
export default config;
