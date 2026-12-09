// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TermsAcceptanceBoundary, termsAccessRemainsAvailable } from "../../src/components/auth/TermsAcceptanceBoundary";
import type { TermsRelease } from "../../src/services/legal/termsRelease";
import document from "../../src/pages/terms/documents/terms-v2.0.json";

const mocks = vi.hoisted(() => ({
  user: { id: "account-a", loading: false },
  read: vi.fn(),
  accept: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/hooks/useAuthUser", () => ({ useAuthUser: () => mocks.user }));
vi.mock("@/services/legal/termsAcceptance", () => ({
  getTermsAcceptance: mocks.read,
  recordTermsAcceptance: mocks.accept,
}));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signOut: mocks.signOut } } }));

const release: TermsRelease = {
  version: "2.0",
  documentSha256: "a".repeat(64),
  effectiveAt: "2026-12-08T21:00:00Z",
  effectiveDate: "2026-12-09",
};

function app(path = "/charts") {
  return <MemoryRouter initialEntries={[path]}>
    <TermsAcceptanceBoundary release={release}><div>Application content</div></TermsAcceptanceBoundary>
  </MemoryRouter>;
}

beforeEach(() => {
  mocks.user.id = "account-a";
  mocks.user.loading = false;
  mocks.read.mockReset().mockResolvedValue(null);
  mocks.accept.mockReset().mockResolvedValue({ user_id: "account-a", version: "2.0" });
  mocks.signOut.mockReset().mockResolvedValue({ error: null });
});
afterEach(cleanup);

describe("versioned legal document and shared Terms acceptance candidate", () => {
  it("binds the reviewed 15-section document to the exact registered operator", () => {
    expect(document.operator).toBe("WAKILISHA Creative Enterprises");
    expect(document.version).toBe("2.0");
    expect(document.sections).toHaveLength(15);
  });
  it("does not treat loading, sign-in or an existing account as acceptance", async () => {
    render(app());
    await screen.findByRole("button", { name: "Accept Terms and continue" });
    expect(mocks.accept).not.toHaveBeenCalled();
    expect(screen.queryByText("Application content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accept Terms and continue" }));
    await screen.findByText("Application content");
    expect(mocks.accept).toHaveBeenCalledWith("account-a", release);
  });
  it("admits a returning account only after persisted acceptance readback", async () => {
    mocks.read.mockResolvedValue({ user_id: "account-a", version: "2.0" });
    render(app());
    await screen.findByText("Application content");
    expect(mocks.accept).not.toHaveBeenCalled();
  });
  it("keeps a failed receipt write unaccepted and retryable", async () => {
    mocks.accept.mockRejectedValue(new Error("receipt failed"));
    render(app());
    fireEvent.click(await screen.findByRole("button", { name: "Accept Terms and continue" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Application content")).toBeNull();
  });
  it("does not show one account's prior acceptance to the next account", async () => {
    mocks.read.mockResolvedValueOnce({ user_id: "account-a", version: "2.0" });
    const view = render(app());
    await screen.findByText("Application content");
    mocks.user.id = "account-b";
    view.rerender(app());
    await screen.findByRole("button", { name: "Accept Terms and continue" });
    expect(screen.queryByText("Application content")).toBeNull();
    expect(mocks.read).toHaveBeenLastCalledWith("account-b", release);
  });
  it("does not mount application content before restored-session identity is known", () => {
    mocks.user.id = "";
    mocks.user.loading = true;
    render(app());
    expect(screen.getByRole("status").textContent).toContain("Loading page");
    expect(screen.queryByText("Application content")).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.accept).not.toHaveBeenCalled();
  });
  it("does not read or write receipts for signed-out visitors", async () => {
    mocks.user.id = "";
    render(app());
    await screen.findByText("Application content");
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.accept).not.toHaveBeenCalled();
  });
  it("preserves legal, recovery and account settings access even without acceptance", async () => {
    for (const path of ["/terms", "/privacy", "/contact", "/auth/reset-password", "/settings"]) {
      expect(termsAccessRemainsAvailable(path)).toBe(true);
    }
    expect(termsAccessRemainsAvailable("/charts")).toBe(false);
    render(app("/settings"));
    await screen.findByText("Application content");
    await waitFor(() => expect(mocks.read).toHaveBeenCalled());
    expect(mocks.accept).not.toHaveBeenCalled();
  });
});
