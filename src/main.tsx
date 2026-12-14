import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/wk-ratings.css";
import "./styles/wakilisha-remixicon-compat.css";
import App from "./App";
import { WakilishaDialogProvider } from "@/components/design-system/primitives/DialogProvider";
import { getSiteIdentitySettings } from "@/services/adminSettings/settingsStore";
import { initializeViewportIntegrityObserver } from "@/lib/viewport/viewportIntegrity";
import { governedPublicPath, installGovernedBrandIcons } from "@/components/seo/governedArticleHead";

function syncSavedFavicon() {
  if (typeof document === "undefined") return;
  if (governedPublicPath(window.location.pathname)) {
    installGovernedBrandIcons(document);
    return;
  }

  const faviconUrl = getSiteIdentitySettings().faviconUrl?.trim();
  if (!faviconUrl) return;

  const selectors = ['link[rel="icon"]', 'link[rel="apple-touch-icon"]'];
  selectors.forEach((selector) => {
    let link = document.querySelector<HTMLLinkElement>(selector);
    if (!link) {
      link = document.createElement("link");
      link.rel = selector.includes("apple-touch-icon") ? "apple-touch-icon" : "icon";
      document.head.appendChild(link);
    }
    link.href = faviconUrl;
  });
}

initializeViewportIntegrityObserver();
syncSavedFavicon();
window.addEventListener("wk_settings_changed", syncSavedFavicon);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WakilishaDialogProvider>
      <App />
    </WakilishaDialogProvider>
  </StrictMode>,
);
