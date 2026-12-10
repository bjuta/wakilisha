import {
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  Navigate,
  useLocation,
} from "react-router-dom";
import { useAuthUser } from "@/hooks/useAuthUser";
import { termsAccessRemainsAvailable } from "@/services/legal/termsRelease";
import {
  getRegistryOnboardingState,
} from "@/services/community/registryOnboarding";

type GateState =
  | "clear"
  | "checking"
  | "onboarding";

export function RegistryOnboardingGate({
  children,
}: {
  children: ReactNode;
}) {
  const authUser = useAuthUser();
  const location = useLocation();
  // The enacted Terms gate allows legal and account-management access.
  // Onboarding must not redirect those routes before a user can decide.
  const bypassOnboarding =
    location.pathname === "/auth" ||
    (__WK_TERMS_V2_ENACTED__ && termsAccessRemainsAvailable(location.pathname));
  const hasGuestFollowIntent =
    location.pathname === "/following"
    && new URLSearchParams(
      location.search,
    ).has("followIntent");
  const [gate, setGate] =
    useState<GateState>("clear");

  useEffect(() => {
    let alive = true;

    if (
      authUser.loading
      || bypassOnboarding
    ) {
      return () => {
        alive = false;
      };
    }

    if (!authUser.id) {
      setGate("clear");
      return () => {
        alive = false;
      };
    }

    setGate("checking");

    getRegistryOnboardingState()
      .then((state) => {
        if (!alive) {
          return;
        }

        setGate(
          state.status === "not_started"
          && !hasGuestFollowIntent
            ? "onboarding"
            : "clear",
        );
      })
      .catch((error) => {
        console.warn(
          "Could not check onboarding state:",
          error,
        );

        if (alive) {
          setGate("clear");
        }
      });

    return () => {
      alive = false;
    };
  }, [
    authUser.id,
    authUser.loading,
    bypassOnboarding,
    hasGuestFollowIntent,
  ]);

  if (
    !authUser.loading
    && authUser.id
    && gate === "checking"
    && !bypassOnboarding
  ) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--wk-bg)] text-[var(--wk-text)]">
        <div className="text-[18px] font-black tracking-[-0.04em]">
          WAKILISHA
          <span className="text-[var(--wk-brand)]">
            .
          </span>
        </div>
      </div>
    );
  }

  if (
    !authUser.loading
    && authUser.id
    && gate === "onboarding"
    && !bypassOnboarding
  ) {
    return (
      <Navigate
        to="/start"
        replace
      />
    );
  }

  return children;
}
