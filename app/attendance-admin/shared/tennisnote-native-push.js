(function () {
  // OS permission and an FCM/APNs token are not a confirmed server binding.
  // The token is sent only in the existing authenticated registration RPC.
  window.TennisNotePushRegistration = Object.freeze({
    async register({ client, profileId, deviceId, platform, token, isCurrent }) {
      const uuid = (v) => typeof v === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
      if (!client?.rpc || !client?.selectRows || !uuid(profileId) || !deviceId || !token
        || !["android", "ios"].includes(platform) || typeof isCurrent !== "function" || !isCurrent()) {
        throw new Error("push_registration_context_unavailable");
      }
      const registeredId = await client.rpc("tn_register_push_device", {
        target_platform: platform, target_device_id: deviceId, target_push_token: token,
      });
      if (!uuid(registeredId) || !isCurrent()) throw new Error("push_registration_unconfirmed");
      const rows = await client.selectRows("tn_push_devices", {
        select: "id,user_id,platform,device_id,enabled",
        filters: { id: registeredId, user_id: profileId, platform, device_id: deviceId }, limit: 1,
      });
      if (!isCurrent() || !Array.isArray(rows) || rows.length !== 1
        || rows[0].id !== registeredId || rows[0].user_id !== profileId
        || rows[0].platform !== platform || rows[0].device_id !== deviceId || rows[0].enabled !== true) {
        throw new Error("push_registration_unconfirmed");
      }
      return true;
    },
  });
  const capacitor = window.Capacitor;
  if (!capacitor?.isNativePlatform?.()) {
    window.TennisNoteNativePush = null;
    window.TennisNoteNativePushReadiness = async () => ({ ready: false, reason: "native_runtime_unavailable" });
    return;
  }
  function resolvePlugin(name) {
    const installed = capacitor.Plugins?.[name];
    if (installed) return installed;
    return typeof capacitor.registerPlugin === "function"
      ? capacitor.registerPlugin(name, {})
      : null;
  }

  const pushPlugin = resolvePlugin("PushNotifications");
  const runtimePlugin = resolvePlugin("TennisNoteNativeRuntime");

  async function permissionFallback(reason) {
    let permission = null;
    try {
      permission = await pushPlugin?.checkPermissions?.();
    } catch {
      permission = null;
    }
    const notificationDenied = permission?.receive === "denied";
    return {
      ready: notificationDenied,
      firebaseReady: false,
      reason,
      notificationsEnabled: !notificationDenied,
      runtimePermissionRequired: false,
    };
  }

  async function nativePushReadiness() {
    if (capacitor.getPlatform?.() !== "android") {
      return { ready: true, firebaseReady: true, reason: "not_android", notificationsEnabled: true, runtimePermissionRequired: false };
    }
    if (!runtimePlugin?.getPushReadiness) return permissionFallback("runtime_guard_unavailable");
    try {
      const result = await runtimePlugin.getPushReadiness();
      if (
        typeof result?.ready !== "boolean"
        || typeof result?.notificationsEnabled !== "boolean"
        || typeof result?.runtimePermissionRequired !== "boolean"
      ) {
        return permissionFallback("runtime_guard_invalid");
      }
      const firebaseReady = result?.ready === true;
      const notificationsEnabled = result?.notificationsEnabled !== false;
      const runtimePermissionRequired = result?.runtimePermissionRequired === true;
      const notificationDisabled = !notificationsEnabled && !runtimePermissionRequired;
      return {
        // Older bundled modular clients check `ready` before inspecting the OS
        // notification state. Let them reach the permission classification while
        // keeping the Firebase result separate for the registration guard below.
        ready: firebaseReady || notificationDisabled,
        firebaseReady,
        reason: firebaseReady ? "ready" : String(result?.reason || "firebase_not_ready"),
        notificationsEnabled,
        runtimePermissionRequired,
      };
    } catch {
      return permissionFallback("runtime_guard_failed");
    }
  }

  window.TennisNoteNativePushReadiness = nativePushReadiness;
  window.TennisNoteNativePush = new Proxy(pushPlugin, {
    get(target, property) {
      if (property === "checkPermissions") {
        return async (...args) => {
          const readiness = await nativePushReadiness();
          if (readiness.notificationsEnabled === false && readiness.runtimePermissionRequired !== true) {
            return { receive: "denied" };
          }
          return target.checkPermissions(...args);
        };
      }
      if (property === "register") {
        return async (...args) => {
          const readiness = await nativePushReadiness();
          if (readiness.notificationsEnabled === false && readiness.runtimePermissionRequired !== true) {
            const error = new Error("native_notifications_disabled");
            error.code = "notifications_disabled";
            throw error;
          }
          if (readiness.firebaseReady !== true) {
            const error = new Error("native_push_unavailable");
            error.code = readiness.reason;
            throw error;
          }
          return target.register(...args);
        };
      }
      const value = target[property];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
})();
