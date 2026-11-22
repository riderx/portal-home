import { createRoot } from "react-dom/client";
import { App } from "./App";
import { boot } from "./lib/boot";
import "./styles/tokens.css";
import "./styles/app.css";

declare global {
  interface Window {
    __PH_BOOTED?: boolean;
  }
}

const params = new URLSearchParams(location.search);
const mock = params.get("mock") === "1";

window.__PH_BOOTED = true; // tells the inline watchdog in index.html that the bundle ran
const bootErr = document.getElementById("boot-error");
if (bootErr) bootErr.style.display = "none";
document.documentElement.classList.add("js-ok");
if (/Android/.test(navigator.userAgent)) document.documentElement.classList.add("is-android");

const root = createRoot(document.getElementById("root")!);
root.render(<App />);
void boot({ mock }).catch((e) => {
  console.error("boot failed", e);
});
