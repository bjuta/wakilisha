// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ChartMethodologyPage from "../../src/pages/charts/methodology/page";
import { TermsV2Document } from "../../src/pages/terms/TermsV2Review";
import document from "../../src/pages/terms/documents/terms-v2.0.json";
import { TOP100_METHODOLOGY } from "../../src/services/chartsPublic/publicMethodology";

afterEach(cleanup);

describe("public document presentation", () => {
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

  it("renders all approved legal sections and blocks without changing their text", () => {
    const { container } = render(<MemoryRouter><TermsV2Document /></MemoryRouter>);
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
  });

  it("retains the dated archive link and distinguishes enactment from review", () => {
    render(<MemoryRouter><TermsV2Document effectiveDate="2026-12-10" /></MemoryRouter>);
    expect(screen.getByText("2026-12-10").getAttribute("datetime")).toBe("2026-12-10");
    expect(screen.getByRole("link", { name: "Previous Terms of Service (19 June 2026)" }).getAttribute("href")).toBe("/terms?version=2026-06-19");
    expect(screen.queryByText("Version 2.0 · Review text · Not yet in force")).toBeNull();
  });
});
