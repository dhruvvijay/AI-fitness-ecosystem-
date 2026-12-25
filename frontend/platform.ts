import { Capacitor } from "@capacitor/core";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
export const native = Capacitor.isNativePlatform();
export const ios = Capacitor.getPlatform() === "ios";
export const configured = import.meta.env.VITE_API_ORIGIN || "";
export const origin = native
  ? configured ||
    (import.meta.env.VITE_SERVER_SETUP === "1"
      ? localStorage.getItem("pulse.server")
      : "") ||
    ""
  : "";
const key = "pulse.refresh.v1";
let access = "",
  refresh = "",
  persist = false;
export async function restoreSession() {
  const record = await SecureStorage.get(key);
  if (typeof record === "string") {
    const saved = JSON.parse(record);
    if (saved.server === origin) {
      refresh = saved.token;
      persist = true;
    }
  }
  return !!refresh;
}
export async function clearSession() {
  access = "";
  refresh = "";
  persist = false;
  if (!native) return;
  await SecureStorage.remove(key);
  await cancelAlerts().catch(() => {});
}
export async function mobileFetch(path: string, body: any, method: string) {
  const token = path === "auth/refresh" ? refresh : access;
  const response = await fetch(origin + "/api/v1/" + path, {
    method,
    credentials: "omit",
    redirect: "error",
    headers: {
      "X-Pulse": "1",
      "X-Pulse-Client": "native",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  }).catch(() => {
    throw Error(
      "Unable to reach PulseFit. Check your connection and try again.",
    );
  });
  if (response.ok && (path === "auth/login" || path === "auth/refresh")) {
    const value = await response.clone().json();
    if (!value.access || !value.refresh)
      throw Error("The server does not support mobile sign-in.");
    if (path === "auth/login") persist = !!body.remember;
    if (persist)
      await SecureStorage.set(
        key,
        JSON.stringify({ server: origin, token: value.refresh }),
      );
    else await SecureStorage.remove(key);
    access = value.access;
    refresh = value.refresh;
  }
  if (
    (response.ok &&
      (path.startsWith("auth/logout") ||
        (path === "users/me" && method === "DELETE"))) ||
    (path === "auth/refresh" && response.status === 401)
  )
    await clearSession();
  return response;
}
export async function takeMealPhoto() {
  const { Camera } = await import("@capacitor/camera");
  const result = await Camera.takePhoto({
    quality: 85,
    targetWidth: 1440,
    targetHeight: 1440,
    saveToGallery: false,
  });
  if (!result.uri && !result.webPath) throw Error("No photo captured.");
  const image = await fetch(
    result.webPath || Capacitor.convertFileSrc(result.uri!),
  );
  const blob = await image.blob();
  return new File([blob], "meal.jpg", { type: blob.type || "image/jpeg" });
}
export async function shareExport(data: unknown) {
  const { Filesystem, Directory, Encoding } =
    await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  const path = "pulsefit-" + Date.now() + ".json";
  const result = await Filesystem.writeFile({
    directory: Directory.Cache,
    path,
    data: JSON.stringify(data, null, 2),
    encoding: Encoding.UTF8,
  });
  try {
    await Share.share({ title: "PulseFit export", files: [result.uri] });
  } finally {
    setTimeout(
      () =>
        Filesystem.deleteFile({ directory: Directory.Cache, path }).catch(
          () => {},
        ),
      60000,
    );
  }
}
export async function cancelAlerts() {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel(pending);
  await LocalNotifications.removeAllDeliveredNotifications();
}
export async function scheduleAlerts(reminders: any[]) {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  if ((await LocalNotifications.requestPermissions()).display !== "granted")
    throw Error("Allow notifications in device settings to receive reminders.");
  await cancelAlerts();
  if (reminders.length)
    await LocalNotifications.schedule({
      notifications: reminders.map((r) => {
        const [hour, minute] = r.data.time.split(":").map(Number);
        return {
          id: r.id,
          title: "PulseFit",
          body: "Time for your daily reminder. Open PulseFit for details.",
          schedule: {
            on: { hour, minute },
            repeats: true,
            allowWhileIdle: false,
          },
        };
      }),
    });
}
export async function stepTotal() {
  const { Health } = await import("@capgo/capacitor-health");
  const { available } = await Health.isAvailable();
  if (!available)
    throw Error(
      ios
        ? "Apple Health is unavailable on this device."
        : "Install or update Health Connect to import steps.",
    );
  await Health.requestAuthorization({ read: ["steps"], write: [] });
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const result = await Health.queryAggregated({
    dataType: "steps",
    startDate: start.toISOString(),
    endDate: new Date().toISOString(),
    bucket: "day",
    aggregation: "sum",
  });
  const amount = Math.round(
    result.samples.reduce((sum, s) => sum + s.value, 0),
  );
  if (!amount)
    throw Error(
      "No steps available. Check step permissions and data for today.",
    );
  return amount;
}
export async function heartMonitor(
  onDevice: (name: string) => Promise<any>,
  onPulse: (reading: DataView) => void,
  closed: () => void,
) {
  const { BleClient, numberToUUID } =
    await import("@capacitor-community/bluetooth-le");
  const service = numberToUUID(0x180d),
    measurement = numberToUUID(0x2a37);
  await BleClient.initialize({ androidNeverForLocation: true });
  const device = await BleClient.requestDevice({ services: [service] });
  const id = device.deviceId;
  await BleClient.connect(id, closed);
  try {
    await onDevice(device.name || "Heart rate monitor");
    await BleClient.startNotifications(id, service, measurement, onPulse);
  } catch (e) {
    await BleClient.disconnect(id);
    throw e;
  }
  return {
    gatt: { disconnect: () => BleClient.disconnect(id).catch(() => {}) },
  };
}
