import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.eidolon.companion",
  appName: "SC Line",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: true,
    adjustMarginsForEdgeToEdge: "disable",
    webContentsDebuggingEnabled: false,
  },
};

export default config;
