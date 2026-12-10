import { lazy, Suspense } from "react";
import { BrowserRouter } from "react-router-dom";
import { AppRoutes } from "./router";
import { I18nextProvider } from "react-i18next";
import i18n from "./i18n";
import "./design-system/wakilisha.tokens.css";
import "./design-system/wakilisha.elements.foundation.css";
import "./design-system/wakilisha.elements.motion.css";
import "./design-system/wakilisha.viewport-integrity.css";
import { ThemeProvider } from "./components/design-system/theme/ThemeProvider";
import { AccentProvider } from "./components/design-system/theme/AccentProvider";
import { PlayerProvider } from "./context/PlayerContext";
import { TERMS_V2_RELEASE } from "./services/legal/termsRelease";
import { RecoveryRedirectGuard } from "./components/auth/RecoveryRedirectGuard";
import { PageTitle } from "./components/seo/PageTitle";
import ScrollRestoration from "./components/base/ScrollRestoration";
import DeferredAnalyticsBoundary from "./components/analytics/DeferredAnalyticsBoundary";

const TermsAcceptanceBoundary = __WK_TERMS_V2_ENACTED__
  ? lazy(() => import("./components/auth/TermsAcceptanceBoundary").then(module => ({ default: module.TermsAcceptanceBoundary })))
  : null;

function App() {
  return (
    <I18nextProvider i18n={i18n}>
      <BrowserRouter basename={__BASE_PATH__}>
        <ThemeProvider>
          <AccentProvider>
            <PlayerProvider>
              <RecoveryRedirectGuard />
              <PageTitle />
              <ScrollRestoration />
              <DeferredAnalyticsBoundary />
              <div className="page-transition">
                <Suspense
                  fallback={
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex min-h-[40vh] items-center justify-center px-6 text-sm text-foreground-600"
                    >
                      Loading page.
                    </div>
                  }
                >
                  {__WK_TERMS_V2_ENACTED__ && TERMS_V2_RELEASE && TermsAcceptanceBoundary ? <TermsAcceptanceBoundary release={TERMS_V2_RELEASE}><AppRoutes /></TermsAcceptanceBoundary> : <AppRoutes />}
                </Suspense>
              </div>
            </PlayerProvider>
          </AccentProvider>
        </ThemeProvider>
      </BrowserRouter>
    </I18nextProvider>
  );
}

export default App;
