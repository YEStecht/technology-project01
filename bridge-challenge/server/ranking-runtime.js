// Only the function environment chooses a runtime. A second, live switch
// in config/access is checked by rankingIdentity, including inside writes.
export function rankingRuntimeEnabled(projectId, env) {
  if (projectId === "demo-bridge-challenge") {
    return env.BRIDGE_RANKING_EMULATOR === "1" &&
      env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18088" &&
      env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9099";
  }
  return projectId === "bridge-challenge" && env.BRIDGE_RANKING_PRODUCTION === "1" &&
    !env.BRIDGE_RANKING_EMULATOR && !env.FIRESTORE_EMULATOR_HOST && !env.FIREBASE_AUTH_EMULATOR_HOST;
}
