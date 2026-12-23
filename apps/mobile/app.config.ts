import type { ExpoConfig } from "expo/config";
const config: ExpoConfig = {
  name: process.env.APP_NAME || "Saathi",
  slug: "saathi",
  owner: "mochak_2203_07",
  extra: {
    eas: { projectId: "256ecd1c-e4c6-4bed-ba80-9dec1bdb63a6" },
  },
  scheme: "saathi",
  version: "0.1.2",
  icon: "./assets/mark.png",
  userInterfaceStyle: "automatic",
  orientation: "portrait",
  android: {
    package: "dev.saathi.assistant",
    versionCode: 3,
    allowBackup: false,
    permissions: [
      "RECORD_AUDIO",
      "READ_CONTACTS",
      "POST_NOTIFICATIONS",
      "RECEIVE_BOOT_COMPLETED",
      "com.android.alarm.permission.SET_ALARM",
    ],
    blockedPermissions: [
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
  ],
};
export default config;
