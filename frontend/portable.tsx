import { createRoot } from "react-dom/client";
import { DeviceJournal } from "./device";
import logo from "./public/logo.svg?raw";
import "./style.css";
import "./portable.css";
createRoot(document.getElementById("root")!).render(
  <DeviceJournal
    connect={undefined}
    portable
    logo={"data:image/svg+xml," + encodeURIComponent(logo)}
  />,
);
if (
  document.querySelector("link[rel=manifest]") &&
  location.protocol !== "file:" &&
  "serviceWorker" in navigator
) {
  const status = document.getElementById("offline")!;
  status.textContent = "Saving the offline app…";
  navigator.serviceWorker
    .register("./sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      status.textContent = "Available offline on this device";
      setTimeout(() => status.remove(), 3500);
    })
    .catch(
      () =>
        (status.textContent =
          "Offline setup failed. Open in Safari or Edge and reload."),
    );
}
