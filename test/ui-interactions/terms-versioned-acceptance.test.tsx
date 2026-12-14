// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router-dom";
import { TermsAcceptanceBoundary, termsAccessRemainsAvailable } from "../../src/components/auth/TermsAcceptanceBoundary";
import { TERMS_V2_RELEASE, type TermsRelease } from "../../src/services/legal/termsRelease";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import document from "../../src/pages/terms/documents/terms-v2.0.json";
import ChartMethodologyPage from "../../src/pages/charts/methodology/page";
import { TermsV2Document } from "../../src/pages/terms/TermsV2Review";
import { TOP100_METHODOLOGY } from "../../src/services/chartsPublic/publicMethodology";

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
    <TermsAcceptanceBoundary release={release}><div>Application content <Link to="/charts">Return to charts</Link></div></TermsAcceptanceBoundary>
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
  it("binds the exact registered operator and renders the complete canonical document in the established Workbook layout", () => {
    expect(document.operator).toBe("WAKILISHA Creative Enterprises");
    expect(document.version).toBe("2.0");
    expect(document.sections).toHaveLength(15);
    expect(TERMS_V2_RELEASE).not.toBeNull();
    expect(TERMS_V2_RELEASE?.version).toBe(document.version);
    expect(TERMS_V2_RELEASE?.documentSha256).toBe(createHash("sha256").update(readFileSync("src/pages/terms/documents/terms-v2.0.json")).digest("hex"));
    const instant = new Date(TERMS_V2_RELEASE!.effectiveAt);
    expect(Number.isFinite(instant.getTime())).toBe(true);
    const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
    const part = (type: string) => localDate.find(value => value.type === type)?.value;
    expect(TERMS_V2_RELEASE?.effectiveDate).toBe(`${part("year")}-${part("month")}-${part("day")}`);
    const { container, rerender } = render(<MemoryRouter><TermsV2Document /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: document.title }).classList.contains("wk-editorial-title")).toBe(true);
    expect(screen.getByText("Version 2.0 · Review text · Not yet in force")).toBeTruthy();
    const rendered = container.querySelectorAll("article .wk-editorial-section");
    expect(rendered).toHaveLength(document.sections.length);
    document.sections.forEach((section, index) => {
      const node = rendered[index] as HTMLElement;
      expect(within(node).getByRole("heading", { level: 2, name: section.title })).toBeTruthy();
      const expected = section.content.flatMap(block => block.kind === "list" ? (block.items ?? []) : [block.text]);
      expect(Array.from(node.querySelectorAll("p, li")).map(el => el.textContent)).toEqual(expected);
    });
    for (const link of container.querySelectorAll('nav a[href^="#"]')) {
      expect(container.querySelector(link.getAttribute("href")!)).not.toBeNull();
    }
    rerender(<MemoryRouter><TermsV2Document effectiveDate="2026-12-10" /></MemoryRouter>);
    expect(screen.getByText("2026-12-10").getAttribute("datetime")).toBe("2026-12-10");
    expect(screen.getByRole("link", { name: "Previous Terms of Service (19 June 2026)" }).getAttribute("href")).toBe("/terms?version=2026-06-19");
    expect(screen.queryByText("Version 2.0 · Review text · Not yet in force")).toBeNull();
  });
  it("uses the established Workbook editorial structure and retains chart authority and links", () => {
    const { container } = render(<MemoryRouter><ChartMethodologyPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "Chart methodology" }).classList.contains("wk-editorial-title")).toBe(true);
    expect(container.querySelectorAll("article .wk-editorial-section")).toHaveLength(7);
    expect(screen.getByText(TOP100_METHODOLOGY)).toBeTruthy();
    expect(screen.getByRole("link", { name: "All charts" }).getAttribute("href")).toBe("/charts");
    expect(screen.getByRole("link", { name: "Explore the Kenya Top 100" }).getAttribute("href")).toBe("/charts/top100");
    expect(screen.getByRole("link", { name: "contact WAKILISHA" }).getAttribute("href")).toBe("/contact");
    for (const link of container.querySelectorAll('nav a[href^="#"]')) {
      expect(container.querySelector(link.getAttribute("href")!)).not.toBeNull();
    }
  });
  it("does not treat loading, sign-in or an existing account as acceptance", async () => {
    render(app());
    await screen.findByRole("dialog", { name: "Our Terms and Conditions" });
    await screen.findByRole("button", { name: "Accept Terms and continue" });
    expect(mocks.accept).not.toHaveBeenCalled();
    expect(screen.queryByText("Application content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accept Terms and continue" }));
    await screen.findByText("Application content");
    expect(mocks.accept).toHaveBeenCalledWith("account-a", release);
  });
  it("dismisses without accepting or signing out, and does not automatically reopen for that account", async () => {
    render(app());
    const dialog=await screen.findByRole("dialog", {name:"Our Terms and Conditions"});
    fireEvent.click(within(dialog).getByRole("button", {name:"Not now"}));
    await screen.findByText("Application content");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.accept).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", {name:"Return to charts"}));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Application content")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name:"Review Terms"}));
    await screen.findByRole("dialog", {name:"Our Terms and Conditions"});
    expect(mocks.accept).not.toHaveBeenCalled();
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
