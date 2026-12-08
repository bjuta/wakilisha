import { expect, test } from "@playwright/test";

const FIXTURE = "/test/ui-browser/fixtures/interaction.html";

async function viewportState(
  page: import("@playwright/test").Page,
) {
  return await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
    ),
    scale: window.visualViewport?.scale ?? 1,
  }));
}

test("mobile editable controls keep a 16px floor without changing page scale", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);

  const initial = await viewportState(page);
  expect(initial.scrollWidth).toBeLessThanOrEqual(
    initial.clientWidth + 2,
  );

  await page
    .getByRole("button", { name: "Open interaction sheet" })
    .click();

  const dialog = page.getByRole("dialog", {
    name: "Interaction acceptance",
  });
  await expect(dialog).toBeVisible();

  const editables = [
    {
      locator: dialog.locator(
        '[role="combobox"][aria-label="Acceptance picker"]',
      ),
      closesPopup: true,
    },
    {
      locator: dialog.locator(
        'input[aria-label="Following field"]',
      ),
      closesPopup: false,
    },
    {
      locator: dialog.locator(
        'textarea[aria-label="Legacy compact field"]',
      ),
      closesPopup: false,
    },
    {
      locator: dialog.locator(
        '[contenteditable="true"][aria-label="Editable note"]',
      ),
      closesPopup: false,
    },
  ];

  for (const { locator: editable, closesPopup } of editables) {
    await expect(editable).toBeAttached();

    const fontSize = await editable.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );
    expect(fontSize).toBeGreaterThanOrEqual(16);

    const beforeFocus = await viewportState(page);
    await editable.focus();
    await page.waitForTimeout(350);
    const afterFocus = await viewportState(page);

    expect(afterFocus.scrollWidth).toBeLessThanOrEqual(
      afterFocus.clientWidth + 2,
    );
    expect(afterFocus.scale).toBeLessThanOrEqual(
      beforeFocus.scale + 0.01,
    );

    if (closesPopup) {
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await expect(dialog).toBeVisible();
    }
  }
});

test("tall shared Modal stays viewport-bound with its action footer visible", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);
  await page
    .getByRole("button", { name: "Open tall interaction modal" })
    .click();

  const dialog = page.getByRole("dialog", {
    name: "Tall interaction acceptance",
  });
  const panel = dialog.locator("[data-wk-modal-panel]").or(
    page.locator("[data-wk-modal-panel]"),
  );
  const body = page.locator("[data-wk-modal-body]");
  const footer = page.locator("[data-wk-modal-footer]");
  const action = page.getByRole("button", {
    name: "Pinned modal action",
  });

  await expect(dialog).toBeVisible();
  await expect(action).toBeVisible();

  const geometry = await page.evaluate(() => {
    const panel = document.querySelector("[data-wk-modal-panel]") as HTMLElement;
    const body = document.querySelector("[data-wk-modal-body]") as HTMLElement;
    const footer = document.querySelector("[data-wk-modal-footer]") as HTMLElement;
    const action = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Pinned modal action",
    ) as HTMLButtonElement;

    const rect = (element: HTMLElement) => {
      const value = element.getBoundingClientRect();
      return {
        top: value.top,
        bottom: value.bottom,
        left: value.left,
        right: value.right,
      };
    };

    return {
      panel: rect(panel),
      body: rect(body),
      footer: rect(footer),
      action: rect(action),
      bodyScrollable: body.scrollHeight > body.clientHeight,
      viewportHeight: window.visualViewport?.height ?? window.innerHeight,
      viewportWidth: window.visualViewport?.width ?? window.innerWidth,
    };
  });

  expect(geometry.panel.top).toBeGreaterThanOrEqual(0);
  expect(geometry.panel.bottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 1,
  );
  expect(geometry.panel.left).toBeGreaterThanOrEqual(0);
  expect(geometry.panel.right).toBeLessThanOrEqual(
    geometry.viewportWidth + 1,
  );
  expect(geometry.bodyScrollable).toBe(true);
  expect(geometry.footer.bottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 1,
  );
  expect(geometry.action.bottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 1,
  );

  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(action).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(panel).toBeVisible();
});

test("anchored WAKILISHA date picker opens beside the current scrolled trigger", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);

  const trigger = page.getByRole("button", { name: "Fixture date" });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();

  const picker = page.getByRole("dialog", { name: "Fixture date" });
  await expect(picker).toBeVisible();

  const geometry = await page.evaluate(() => {
    const trigger = document.querySelector(
      'button[aria-label="Fixture date"]',
    ) as HTMLButtonElement;
    const popover = document.querySelector(
      "[data-wk-temporal-popover]",
    ) as HTMLElement;

    const triggerRect = trigger.getBoundingClientRect();
    const dialogRect = popover.getBoundingClientRect();

    return {
      trigger: {
        top: triggerRect.top,
        bottom: triggerRect.bottom,
        left: triggerRect.left,
        right: triggerRect.right,
      },
      dialog: {
        top: dialogRect.top,
        bottom: dialogRect.bottom,
        left: dialogRect.left,
        right: dialogRect.right,
      },
      viewportHeight: window.visualViewport?.height ?? window.innerHeight,
      viewportWidth: window.visualViewport?.width ?? window.innerWidth,
    };
  });

  expect(geometry.dialog.top).toBeGreaterThanOrEqual(0);
  expect(geometry.dialog.left).toBeGreaterThanOrEqual(0);
  expect(geometry.dialog.bottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 1,
  );
  expect(geometry.dialog.right).toBeLessThanOrEqual(
    geometry.viewportWidth + 1,
  );

  const belowGap = Math.abs(
    geometry.dialog.top - geometry.trigger.bottom,
  );
  const aboveGap = Math.abs(
    geometry.trigger.top - geometry.dialog.bottom,
  );
  expect(Math.min(belowGap, aboveGap)).toBeLessThanOrEqual(16);
});

test("finite WAKILISHA selection stays anchored and browser-chrome free inside a Sheet", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);
  await page
    .getByRole("button", { name: "Open interaction sheet" })
    .click();

  const trigger = page.locator(
    '[data-wk-select-trigger][aria-label="Finite acceptance choice"]',
  );
  await trigger.click();

  const listbox = page.getByRole("listbox");
  const popover = page.locator("[data-wk-select-popover]");
  await expect(listbox).toBeVisible();
  await expect(popover).toBeVisible();
  const nativeSelectBridges = await page.locator("select").evaluateAll(
    (selects) => selects.map((element) => {
      const hiddenContainer = element.closest(
        '[aria-hidden="true"][data-a11y-ignore="aria-hidden-focus"]',
      ) as HTMLElement | null;
      const rect = hiddenContainer?.getBoundingClientRect();
      const style = hiddenContainer ? getComputedStyle(hiddenContainer) : null;

      return {
        tabIndex: element.tabIndex,
        hiddenByReactAria: Boolean(hiddenContainer),
        containerWidth: rect?.width ?? null,
        containerHeight: rect?.height ?? null,
        containerClip: style?.clip ?? null,
        containerClipPath: style?.clipPath ?? null,
      };
    }),
  );
  expect(nativeSelectBridges.length).toBeGreaterThanOrEqual(1);
  for (const bridge of nativeSelectBridges) {
    expect(bridge.tabIndex).toBe(-1);
    expect(bridge.hiddenByReactAria).toBe(true);

    const visuallyClipped =
      bridge.containerClip !== "auto"
      || bridge.containerClipPath !== "none"
      || (
        bridge.containerWidth !== null
        && bridge.containerHeight !== null
        && bridge.containerWidth <= 2
        && bridge.containerHeight <= 2
      );
    expect(visuallyClipped).toBe(true);
  }

  const geometry = await page.evaluate(() => {
    const trigger = document.querySelector(
      '[data-wk-select-trigger][aria-label="Finite acceptance choice"]',
    ) as HTMLElement;
    const popover = document.querySelector(
      "[data-wk-select-popover]",
    ) as HTMLElement;

    const triggerRect = trigger.getBoundingClientRect();
    const listboxRect = popover.getBoundingClientRect();

    return {
      triggerBottom: triggerRect.bottom,
      listboxTop: listboxRect.top,
      listboxBottom: listboxRect.bottom,
      listboxLeft: listboxRect.left,
      listboxRight: listboxRect.right,
      viewportHeight: window.visualViewport?.height ?? window.innerHeight,
      viewportWidth: window.visualViewport?.width ?? window.innerWidth,
    };
  });

  expect(geometry.listboxLeft).toBeGreaterThanOrEqual(0);
  expect(geometry.listboxRight).toBeLessThanOrEqual(
    geometry.viewportWidth + 1,
  );
  expect(geometry.listboxBottom).toBeLessThanOrEqual(
    geometry.viewportHeight + 1,
  );
  expect(Math.abs(geometry.listboxTop - geometry.triggerBottom)).toBeLessThanOrEqual(16);
});

test("long canonical identities stay inside a bounded mobile grid", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);

  const identity = page.locator(
    "[data-viewport-long-identity]",
  );
  await expect(identity).toBeVisible();

  const geometry = await identity.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);

    return {
      left: rect.left,
      right: rect.right,
      width: rect.width,
      overflowWrap: style.overflowWrap,
    };
  });

  const state = await viewportState(page);

  expect(geometry.overflowWrap).toBe("anywhere");
  expect(geometry.left).toBeGreaterThanOrEqual(-1);
  expect(geometry.right).toBeLessThanOrEqual(
    state.clientWidth + 1,
  );
  expect(geometry.width).toBeLessThanOrEqual(
    state.clientWidth + 1,
  );
  expect(state.scrollWidth).toBeLessThanOrEqual(
    state.clientWidth + 2,
  );
});

test("nested Disclosure package rows keep long references and status inside the viewport", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);

  const grid = page.locator("[data-viewport-disclosure-grid]");
  const packageCard = page.locator(
    "[data-viewport-disclosure-package]",
  );
  const reference = page.locator(
    "[data-viewport-disclosure-reference]",
  );
  const status = page.locator(
    "[data-viewport-disclosure-status]",
  );
  const detail = page.locator(
    "[data-viewport-disclosure-detail]",
  );

  for (const element of [
    grid,
    packageCard,
    reference,
    status,
    detail,
  ]) {
    await expect(element).toBeVisible();
  }

  const geometry = await page.evaluate(() => {
    const names = [
      "disclosureGrid",
      "packageCard",
      "reference",
      "status",
      "detail",
    ] as const;

    const selectors = {
      disclosureGrid: "[data-viewport-disclosure-grid]",
      packageCard: "[data-viewport-disclosure-package]",
      reference: "[data-viewport-disclosure-reference]",
      status: "[data-viewport-disclosure-status]",
      detail: "[data-viewport-disclosure-detail]",
    };

    return Object.fromEntries(
      names.map((name) => {
        const element = document.querySelector(
          selectors[name],
        ) as HTMLElement;
        const rect = element.getBoundingClientRect();

        return [
          name,
          {
            left: rect.left,
            right: rect.right,
            width: rect.width,
          },
        ];
      }),
    ) as Record<
      string,
      { left: number; right: number; width: number }
    >;
  });

  const referenceWrap = await reference.evaluate(
    (element) => getComputedStyle(element).overflowWrap,
  );
  const state = await viewportState(page);

  expect(referenceWrap).toBe("anywhere");
  expect(state.scrollWidth).toBeLessThanOrEqual(
    state.clientWidth + 2,
  );

  for (const rect of Object.values(geometry)) {
    expect(rect.left).toBeGreaterThanOrEqual(-1);
    expect(rect.right).toBeLessThanOrEqual(
      state.clientWidth + 1,
    );
    expect(rect.width).toBeLessThanOrEqual(
      state.clientWidth + 1,
    );
  }
});

test("viewport observer reports document overflow instead of hiding it", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(FIXTURE);

  const detail = await page.evaluate(async () => {
    return await new Promise<Record<string, unknown>>(
      (resolve) => {
        const handler = (event: Event) => {
          const custom = event as CustomEvent<
            Record<string, unknown>
          >;

          if (custom.detail.kind !== "document-overflow") {
            return;
          }

          window.removeEventListener(
            "wk_viewport_integrity_violation",
            handler,
          );
          resolve(custom.detail);
        };

        window.addEventListener(
          "wk_viewport_integrity_violation",
          handler,
        );

        const probe = document.createElement("div");
        probe.dataset.viewportOverflowProbe = "true";
        probe.style.width = "2000px";
        probe.style.height = "1px";
        document.body.appendChild(probe);

        window.dispatchEvent(new Event("resize"));
      },
    );
  });

  expect(detail.kind).toBe("document-overflow");
  expect(Number(detail.documentScrollWidth)).toBeGreaterThan(
    Number(detail.layoutViewportWidth),
  );

  await page.evaluate(() => {
    document
      .querySelector(
        '[data-viewport-overflow-probe="true"]',
      )
      ?.remove();
  });
});

test("viewport contract preserves user zoom capability", async ({
  page,
}) => {
  await page.goto(FIXTURE);

  const content = await page
    .locator('meta[name="viewport"]')
    .getAttribute("content");

  expect(content).toContain("width=device-width");
  expect(content).toContain("initial-scale=1.0");
  expect(content).toContain("viewport-fit=cover");
  expect(content).not.toContain("user-scalable=no");
  expect(content).not.toContain("maximum-scale");
});

test("WAKILISHA icon sprite paints a real external SVG symbol", async ({
  page,
}) => {
  await page.goto(FIXTURE);

  const probe = page.locator(
    "[data-wk-icon-sprite-probe]",
  );
  const svg = probe.locator("svg");
  const use = svg.locator("use");

  await expect(probe).toBeVisible();
  await expect(svg).toBeVisible();
  await expect(use).toHaveCount(1);

  const href = await use.getAttribute("href");
  expect(href).toContain(
    "#wk-lucide-home",
  );

  await expect
    .poll(async () => {
      return await use.evaluate((element) => {
        const box = (
          element as SVGUseElement
        ).getBBox();

        return {
          width: box.width,
          height: box.height,
        };
      });
    })
    .toMatchObject({
      width: expect.any(Number),
      height: expect.any(Number),
    });

  const painted = await use.evaluate(
    (element) => {
      const box = (
        element as SVGUseElement
      ).getBBox();

      return (
        box.width > 0
        && box.height > 0
      );
    },
  );

  expect(painted).toBe(true);
});

test("Charts recording review stays viewport-bound, retains draft, and uses shared chrome", async ({ page }, testInfo) => {
  if (testInfo.project.name === "chromium") await page.setViewportSize({width:1440,height:900});
  await page.goto(FIXTURE);
  const queue=page.locator("[data-charts-review-queues] [data-wk-select-trigger]");
  await queue.scrollIntoViewIfNeeded();
  await queue.click();
  await expect(page.getByRole("option",{name:"Duplicates (0)",exact:true})).toBeAttached();
  await page.getByRole("option",{name:"All Appearances (431)",exact:true}).click();
  await expect(queue).toContainText("All Appearances (431)");
  const opener=page.getByRole("button",{name:"Open Charts Review Fixture"});
  await opener.scrollIntoViewIfNeeded();
  // Mobile touch does not necessarily focus a button. Exercise its real pointer path.
  if (testInfo.project.name === "webkit-mobile") await opener.tap();
  else await opener.click();
  const dialog=page.getByRole("dialog",{name:"Recording Review",exact:true});
  const body=page.locator("[data-wk-sheet-body]");
  const footer=page.locator("[data-wk-sheet-footer]");
  const action=dialog.getByRole("button",{name:"Save Recording Fixture"});
  await expect(dialog).toBeVisible();
  await expect(action).toBeVisible();
  const geometry=async()=>await page.evaluate(()=>{
    const body=document.querySelector("[data-wk-sheet-body]") as HTMLElement;
    const footer=document.querySelector("[data-wk-sheet-footer]") as HTMLElement;
    const panel=document.querySelector("[data-wk-sheet-panel]") as HTMLElement;
    return {footerBottom:footer.getBoundingClientRect().bottom,footerTop:footer.getBoundingClientRect().top,
      panelTop:panel.getBoundingClientRect().top,panelRight:panel.getBoundingClientRect().right,
      scrollHeight:body.scrollHeight,clientHeight:body.clientHeight,
      width:document.documentElement.clientWidth,height:window.innerHeight};
  });
  const initial=await geometry();
  expect(initial.scrollHeight).toBeGreaterThan(initial.clientHeight);
  expect(initial.clientHeight).toBeGreaterThan(initial.height*0.45);
  expect(initial.footerBottom).toBeLessThanOrEqual(initial.height+2);
  expect(initial.panelTop).toBeGreaterThanOrEqual(-2);
  expect(initial.panelRight).toBeLessThanOrEqual(initial.width+2);
  await body.evaluate(element=>{element.scrollTop=element.scrollHeight;});
  expect((await geometry()).footerTop).toBeCloseTo(initial.footerTop,0);
  await dialog.getByRole("tab",{name:"Evidence",exact:true}).click();
  await dialog.getByRole("textbox",{name:"Fixture Review Note"}).fill("Retain this draft");
  await dialog.getByRole("tab",{name:"Credits",exact:true}).click();
  await dialog.locator("[data-wk-select-trigger]").click();
  await page.getByRole("option",{name:"Featured",exact:true}).click();
  const consent=dialog.getByRole("checkbox",{name:"Fixture reviewed"});
  await expect(consent).not.toBeChecked();
  // Click the visible WAKILISHA-owned label, not React Aria’s visually hidden native input.
  await dialog.getByText("Fixture reviewed",{exact:true}).click();
  await expect(consent).toBeChecked();
  await expect(action).toBeEnabled();
  await dialog.getByRole("button",{name:"Close and Keep Draft"}).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeVisible();
  await expect(opener).toBeEnabled();
  // Keyboard opening has a distinct focus-restoration contract on both engines.
  await opener.focus();
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[data-wk-select-trigger]")).toContainText("Featured");
  await expect(consent).toBeChecked();
  await expect(action).toBeEnabled();
  await dialog.getByRole("tab",{name:"Evidence",exact:true}).click();
  await expect(dialog.getByRole("textbox",{name:"Fixture Review Note"})).toHaveValue("Retain this draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox",{name:"Fixture Review Note"})).toHaveValue("Retain this draft");
  for(const theme of ["light","dark"]){
    await page.evaluate(value=>document.documentElement.setAttribute("data-wk-theme",value),theme);
    await expect(action).toBeVisible();
    const bounds=await geometry();
    expect(bounds.footerBottom).toBeLessThanOrEqual(bounds.height+2);
    const state=await viewportState(page);
    expect(state.scrollWidth).toBeLessThanOrEqual(state.clientWidth+2);
  }
  await dialog.getByRole("button",{name:"Discard…"}).click();
  const discard=page.getByRole("dialog",{name:"Discard Recording Draft?",exact:true});
  await expect(discard).toBeVisible();
  await discard.getByRole("button",{name:"Keep Editing"}).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox",{name:"Fixture Review Note"})).toHaveValue("Retain this draft");
  await dialog.getByRole("button",{name:"Close and Keep Draft"}).click();
  await expect(dialog).toHaveCount(0);
  const second=page.getByRole("button",{name:"Open Second Charts Recording"});
  await second.click();
  const switching=page.getByRole("dialog",{name:"Switch Recording?",exact:true});
  await expect(switching).toBeVisible();
  await expect(switching).toContainText("Second Recording Fixture");
  await switching.getByRole("button",{name:"Keep Current Draft"}).click();
  await expect(switching).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await opener.click();
  await expect(dialog.getByRole("heading",{name:"Editorial Recording Fixture",exact:true})).toBeVisible();
  await expect(dialog.getByRole("textbox",{name:"Fixture Review Note"})).toHaveValue("Retain this draft");
  await dialog.getByRole("button",{name:"Close and Keep Draft"}).click();
  await expect(dialog).toHaveCount(0);
  await second.click();
  await expect(switching).toBeVisible();
  await switching.getByRole("button",{name:"Discard and Open"}).click();
  await expect(switching).toHaveCount(0);
  await expect(dialog.getByRole("heading",{name:"Second Recording Fixture",exact:true})).toBeVisible();
  await expect(dialog.getByRole("heading",{name:"Editorial Recording Fixture",exact:true})).toHaveCount(0);
  await expect(dialog.getByRole("tab",{name:"Appearances",exact:true})).toHaveAttribute("aria-selected","true");
  await expect(consent).not.toBeChecked();
  await expect(action).toBeDisabled();
  await dialog.getByRole("tab",{name:"Evidence",exact:true}).click();
  await expect(dialog.getByRole("textbox",{name:"Fixture Review Note"})).toHaveValue("");
  await dialog.getByRole("tab",{name:"Credits",exact:true}).click();
  await expect(dialog.locator("[data-wk-select-trigger]")).toContainText("Primary");
  await dialog.getByRole("button",{name:"Close and Keep Draft"}).click();
  await expect(dialog).toHaveCount(0);
});


test("Charts review repeated appearance selections keep header and footer viewport-bound", async ({page}, testInfo) => {
  if (testInfo.project.name === "chromium") await page.setViewportSize({width:1100,height:690});
  await page.goto(FIXTURE);
  await page.getByRole("button",{name:"Open Charts Review Fixture"}).click();
  const dialog=page.getByRole("dialog",{name:"Recording Review",exact:true});
  const panel=page.locator("[data-wk-sheet-panel]");
  const body=page.locator("[data-wk-sheet-body]");
  const footer=page.locator("[data-wk-sheet-footer]");
  const measure=()=>page.evaluate(()=>{
    const p=document.querySelector<HTMLElement>("[data-wk-sheet-panel]")!;
    const b=document.querySelector<HTMLElement>("[data-wk-sheet-body]")!;
    const f=document.querySelector<HTMLElement>("[data-wk-sheet-footer]")!;
    const d=p.querySelector<HTMLElement>("[role=dialog]")!;
    return {panelTop:p.getBoundingClientRect().top,panelBottom:p.getBoundingClientRect().bottom,outerScroll:p.scrollTop,dialogTop:d.getBoundingClientRect().top,footerTop:f.getBoundingClientRect().top,footerBottom:f.getBoundingClientRect().bottom,bodyScroll:b.scrollTop};
  });
  await expect(dialog).toBeVisible();
  const initial=await measure();
  for(const i of [2,4,6,8,10,12,14,16,18,20,22,24]) {
    const name=`Appearance ${i}`;
    const visibleLabel=dialog.getByText(name,{exact:true});
    await visibleLabel.scrollIntoViewIfNeeded();
    await visibleLabel.click();
    const control=dialog.getByRole("checkbox",{name,exact:true});
    await expect(control).toBeChecked();
    // Exercise browser focus scrolling, not only synthetic body.scrollTop changes.
    await control.focus();
    await expect(control).toBeFocused();
    const now=await measure();
    expect(now.outerScroll).toBe(0);
    expect(now.dialogTop).toBeCloseTo(initial.dialogTop,0);
    expect(now.footerTop).toBeCloseTo(initial.footerTop,0);
    expect(now.footerBottom).toBeCloseTo(initial.footerBottom,0);
  }
  expect((await measure()).bodyScroll).toBeGreaterThan(0);
  await body.evaluate(el=>{el.scrollTop=0;});
  await expect(dialog.getByRole("heading",{name:"Recording Review",exact:true})).toBeVisible();
  await expect(footer.getByRole("button",{name:"Save Recording Fixture"})).toBeVisible();
  await expect(dialog.getByText("Appearance 1",{exact:true})).toBeInViewport();
  await expect(panel).toBeVisible();
});
