import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("WAKILISHA picker keyboard state is visible and selection keeps focus", async ({
  page,
}) => {
  await page.goto("/test/ui-browser/fixtures/interaction.html");

  const brandToken = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--wk-brand")
      .trim(),
  );
  expect(brandToken).not.toBe("");

  await page.getByRole("button", { name: "Open interaction sheet" }).click();

  const dialog = page.getByRole("dialog", {
    name: "Interaction acceptance",
  });
  const combobox = dialog.getByRole("combobox", {
    name: "Acceptance picker",
  });

  await combobox.click();
  await expect(combobox).toBeFocused();
  await expect(page.getByRole("listbox")).toBeVisible();

  await combobox.press("ArrowDown");

  const selectedActiveId =
    await combobox.getAttribute("aria-activedescendant");
  expect(selectedActiveId).toBeTruthy();

  const selectedActiveOption = page.locator(`#${selectedActiveId}`);
  await expect(selectedActiveOption).toContainText("Alpha");
  await expect(selectedActiveOption).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await combobox.press("ArrowDown");

  const nextActiveId =
    await combobox.getAttribute("aria-activedescendant");
  expect(nextActiveId).toBeTruthy();

  const nextActiveOption = page.locator(`#${nextActiveId}`);
  await expect(nextActiveOption).toContainText("Beta");
  await expect(nextActiveOption).toHaveAttribute(
    "aria-selected",
    "false",
  );

  const activeBoxShadow = await nextActiveOption.evaluate(
    (element) => getComputedStyle(element).boxShadow,
  );
  expect(activeBoxShadow).not.toBe("none");

  await combobox.press("Enter");

  await expect(combobox).toHaveValue("Beta");
  await expect(combobox).toBeFocused();
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("canonical finite choice controls support keyboard operation", async ({
  page,
}) => {
  await page.goto("/test/ui-browser/fixtures/interaction.html");
  await page.getByRole("button", { name: "Open interaction sheet" }).click();

  const dialog = page.getByRole("dialog", {
    name: "Interaction acceptance",
  });
  const finiteSelect = dialog.getByRole("button", {
    name: "Finite acceptance choice",
  });

  await finiteSelect.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(finiteSelect).toContainText("Beta");

  await finiteSelect.click();
  await expect(page.getByRole("option", { name: "Gamma" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.keyboard.press("Escape");

  const checkbox = dialog.getByRole("checkbox", {
    name: "Acceptance checkbox",
  });
  await checkbox.focus();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();

  const person = dialog.getByRole("radio", { name: "Person" });
  const organization = dialog.getByRole("radio", { name: "Organization" });
  await expect(person).toBeChecked();
  await person.focus();
  await page.keyboard.press("ArrowRight");
  await expect(organization).toBeChecked();
  await expect(organization).toBeFocused();
});

test("nested Escape closes picker before sheet and restores invoker focus", async ({
  page,
}) => {
  await page.goto("/test/ui-browser/fixtures/interaction.html");

  const opener = page.getByRole("button", {
    name: "Open interaction sheet",
  });
  await opener.click();

  const dialog = page.getByRole("dialog", {
    name: "Interaction acceptance",
  });
  const combobox = dialog.getByRole("combobox", {
    name: "Acceptance picker",
  });

  await combobox.click();
  await expect(page.getByRole("listbox")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("critical interaction fixture has no serious automated accessibility violations", async ({
  page,
}) => {
  await page.goto("/test/ui-browser/fixtures/interaction.html");
  await page.getByRole("button", { name: "Open interaction sheet" }).click();

  const field = page.getByRole("textbox", { name: "Following field" });
  const fieldVisuals = await field.evaluate((element) => {
    const styles = getComputedStyle(element);
    return {
      appearance: styles.appearance,
      backgroundColor: styles.backgroundColor,
      color: styles.color,
    };
  });

  expect(fieldVisuals.appearance).toBe("none");
  expect(fieldVisuals.backgroundColor).not.toBe("rgb(255, 255, 255)");
  expect(fieldVisuals.color).not.toBe(fieldVisuals.backgroundColor);

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();

  const blocking = results.violations.filter(
    (violation) =>
      violation.impact === "serious" ||
      violation.impact === "critical",
  );

  expect(blocking).toEqual([]);
});

test("sheet remains bounded in a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/test/ui-browser/fixtures/interaction.html");
  await page.getByRole("button", { name: "Open interaction sheet" }).click();

  const dialog = page.getByRole("dialog", {
    name: "Interaction acceptance",
  });
  await expect(dialog).toBeVisible();

  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});


test("Workbook v4 loads authentic font faces and keeps controls and theme legible across phone, tablet and desktop", async ({ page }) => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/test/ui-browser/fixtures/interaction.html");

    const state = await page.evaluate(async () => {
      const loadedFigtree = await document.fonts.load('400 16px "Figtree"');
      const loadedPlex = await document.fonts.load('400 12px "IBM Plex Mono"');
      const root = document.documentElement;
      const opener = Array.from(document.querySelectorAll("button")).find(
        (button) => button.textContent?.trim() === "Open interaction sheet",
      )!;
      const initial = getComputedStyle(opener);
      const rectangle = opener.getBoundingClientRect();
      const darkBrand = getComputedStyle(root).getPropertyValue("--wk-brand").trim();
      root.setAttribute("data-wk-theme", "light");
      const lightBrand = getComputedStyle(root).getPropertyValue("--wk-brand").trim();
      root.setAttribute("data-wk-theme", "dark");

      return {
        loadedFigtree: loadedFigtree.length,
        loadedPlex: loadedPlex.length,
        bodyFont: getComputedStyle(document.body).fontFamily,
        darkBrand, lightBrand,
        buttonHeight: rectangle.height,
        buttonRadius: initial.borderRadius,
        textColor: initial.color,
        backgroundColor: initial.backgroundColor,
        overflow: Math.max(root.scrollWidth, document.body.scrollWidth) - root.clientWidth,
      };
    });

    expect(state.loadedFigtree).toBeGreaterThan(0);
    expect(state.loadedPlex).toBeGreaterThan(0);
    expect(state.bodyFont).toContain("Figtree");
    expect(state.darkBrand.toLowerCase()).toBe("#85c441");
    expect(state.lightBrand.toLowerCase()).toBe("#4e7425");
    expect(state.buttonHeight).toBeGreaterThanOrEqual(44);
    expect(state.buttonRadius).not.toBe("0px");
    expect(state.textColor).not.toBe(state.backgroundColor);
    expect(state.overflow).toBeLessThanOrEqual(2);

    await page.getByRole("button", { name: "Open interaction sheet" }).click();
    const field = page.getByRole("textbox", { name: "Following field" });
    const control = await field.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { height: rect.height, size: Number.parseFloat(style.fontSize) };
    });
    expect(control.height).toBeGreaterThanOrEqual(44);
    expect(control.size).toBeGreaterThanOrEqual(16);
  }
});


test("Article Story renderer exports full-bleed branded JPEGs in an actual browser", async ({ page }) => {
  // The export must load the real same-origin SVG wordmark from /public/assets.
  let logoRequests = 0;
  await page.route("**/assets/logos/wakilisha-logo-dark.svg", async (route) => {
    logoRequests += 1;
    await route.continue();
  });
  // The fixture is same-origin. Cross-origin production CDN access is an
  // independent live acceptance gate, not something a synthetic image proves.
  await page.route("**/__wk_article_story_fixture.svg", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#c7a06d"/><circle cx="600" cy="580" r="360" fill="#85c441"/></svg>',
    });
  });
  await page.goto("/test/ui-browser/fixtures/interaction.html");

  const exported = await page.evaluate(async () => {
    const modulePath = "/src/components/design-system/share/articleStoryImage.ts";
    const { renderArticleStoryImage } = await import(/* @vite-ignore */ modulePath);
    const imageUrl = new URL("/__wk_article_story_fixture.svg", window.location.origin).href;
    const titles = [
      "Album Review: Alusa Continua",
      "Inside the Album That Changed the Sound of Nairobi and the Artists Who Carried Its Stories Beyond Kenya",
    ];
    const outputs = [];

    for (const title of titles) {
      const blob = await renderArticleStoryImage({
        imageUrl,
        title,
        author: "Hafare Segelan",
        readingTime: 5,
        section: "Album Review",
      });
      const bytes = Array.from(new Uint8Array(await blob.slice(0, 3).arrayBuffer()));
      const bitmap = await createImageBitmap(blob);
      const probe = document.createElement("canvas");
      probe.width = 1;
      probe.height = 1;
      const ctx = probe.getContext("2d")!;
      ctx.drawImage(bitmap, 540, 1880, 1, 1, 0, 0, 1, 1);
      const pixel = Array.from(ctx.getImageData(0, 0, 1, 1).data);
      outputs.push({
        type: blob.type,
        size: blob.size,
        width: bitmap.width,
        height: bitmap.height,
        jpegSignature: bytes,
        bottomDark: pixel[0] < 80 && pixel[1] < 80 && pixel[2] < 80,
      });
      bitmap.close();
    }

    let blockedUnsafeScheme = false;
    try {
      await renderArticleStoryImage({
        imageUrl: "javascript:alert(1)",
        title: titles[0],
        author: "Hafare Segelan",
        readingTime: 5,
        section: "Album Review",
      });
    } catch {
      blockedUnsafeScheme = true;
    }
    return {
      outputs,
      blockedUnsafeScheme,
      displayFont: getComputedStyle(document.documentElement)
        .getPropertyValue("--wk-font-display").trim(),
      brand: getComputedStyle(document.documentElement)
        .getPropertyValue("--wk-brand").trim(),
      figtreeReady: document.fonts.check('800 96px "Figtree"'),
    };
  });

  expect(logoRequests).toBeGreaterThan(0);
  expect(exported.figtreeReady).toBe(true);
  expect(exported.displayFont).toContain("Figtree");
  expect(exported.brand.toLowerCase()).toBe("#85c441");
  expect(exported.blockedUnsafeScheme).toBe(true);
  expect(exported.outputs).toHaveLength(2);
  for (const output of exported.outputs) {
    expect(output.type).toBe("image/jpeg");
    expect(output.size).toBeGreaterThan(20_000);
    expect([output.width, output.height]).toEqual([1080, 1920]);
    expect(output.jpegSignature).toEqual([255, 216, 255]);
    expect(output.bottomDark).toBe(true);
  }
});

/**
 * A real Chromium interaction with the actual Discography drawer. The Edge
 * response is fixture data, not a Production or hosted Preview mutation.
 * The governed authenticated hosted Apply is proved separately.
 */
test("Discography selected-only drawer Clear all and Apply omits every unselected album", async ({ page }) => {
  test.skip(process.env.WK_DISCOGRAPHY_UI_FIXTURE !== "1", "Run in the isolated Discography browser acceptance step");

  const artistId = "10b940ff-3382-42b3-a81b-a30e4028297d";
  const albumId = "9901416999";
  const unselectedAlbumId = "9901416996";
  const laterAlbumId = "9901417999";
  const discoveryEvidence = "acf1b963-9e3e-4dbb-9c61-3fd85e6af339";
  const batchEvidence = [
    "acf1b963-9e3e-4dbb-9c61-3fd85e6af340",
    "acf1b963-9e3e-4dbb-9c61-3fd85e6af341",
    "acf1b963-9e3e-4dbb-9c61-3fd85e6af342",
  ];
  const ids = [albumId, unselectedAlbumId, ...Array.from({ length: 23 }, (_, i) => String(9901417100 + i)), laterAlbumId];
  const discovered: Array<Record<string, unknown>> = [];
  const acquired: Array<Record<string, unknown>> = [];
  const applied: Array<Record<string, unknown>> = [];
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  };
  const album = (id: string, title: string) => ({
    apple_music_id: id,
    title,
    slug: title.toLowerCase().replaceAll(" ", "-"),
    release_type: "single",
    release_date: "2026-10-04",
    upc: null,
    record_label: null,
    genre_names: [],
    artwork_url: null,
    apple_music_url: null,
    track_count: 0,
    tracks: [],
    match_status: "new",
    existing_release: null,
    album_artist_name: "WK Selected Preview Artist",
  });
  await page.route("https://example.supabase.co/functions/v1/ingest-artist-discography", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    const request = route.request().postDataJSON() as Record<string, unknown>;
    if (request.mode === "discover") {
      discovered.push(request);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: cors,
        body: JSON.stringify({
          ok: true,
          mode: "discover",
          storefront: "ke",
          evidence_assertion_id: discoveryEvidence,
          provider_source_payload_fingerprint: "a".repeat(64),
          discovery: {
            discovery_only: true,
            discovery_exhausted: true,
            discovered_album_ids: ids,
            skipped_existing_album_ids: [],
            pending_album_ids: ids,
          },
          duration_ms: 12,
        }),
      });
      return;
    }
    if (request.mode === "acquire") {
      const batch = acquired.length;
      const expected = ids.slice(batch * 10, (batch + 1) * 10);
      expect(request).toMatchObject({
        artist_id: artistId,
        mode: "acquire",
        discovery_evidence_assertion_id: discoveryEvidence,
        album_ids: expected,
      });
      expect(expected.length).toBeGreaterThan(0);
      expect(request.album_ids).toEqual(expected);
      acquired.push(request);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: cors,
        body: JSON.stringify({
          ok: true,
          mode: "acquire",
          artist: { id: artistId, slug: "wk-selected-preview-artist", name: "WK Selected Preview Artist" },
          storefront: "ke",
          albums_searched: expected.length,
          albums_fetched: expected.length,
          albums_failed: [],
          albums: expected.map(id => album(id,
            id === albumId ? "Selected Preview Single" :
            id === unselectedAlbumId ? "Untouched Preview Single" :
            id === laterAlbumId ? "Later Preview Single" : `Catalogue Single ${id}`
          )),
          discovery_evidence_assertion_id: discoveryEvidence,
          requested_album_ids: expected,
          failed_album_ids: [],
          evidence_assertion_id: batchEvidence[batch],
          provider_source_payload_fingerprint: String(batch + 1).repeat(64),
          duration_ms: 12,
        }),
      });
      return;
    }
    if (request.mode === "apply") {
      applied.push(request);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: cors,
        body: JSON.stringify({
          ok: true,
          mode: "apply",
          summary: { merged: 0, canonicalized: 1, ignored: 0, tracks_created: 1, errors: [] },
          duration_ms: 30,
        }),
      });
      return;
    }
    throw new Error("Unexpected Discography fixture mode");
  });

  await page.goto("/test/ui-browser/fixtures/interaction.html");
  await page.getByRole("button", { name: "Open Discography acceptance" }).click();
  const dialog = page.getByRole("dialog", { name: "Apple Music Discography" });
  await expect(dialog.getByText("Selected Preview Single")).toBeVisible();
  await expect(dialog.getByText("Untouched Preview Single")).toBeVisible();
  await expect(dialog.getByText("Later Preview Single")).toBeVisible();
  await expect(dialog.getByText("26 Releases ready for review")).toBeVisible();
  expect(discovered).toEqual([{ artist_id: artistId, mode: "discover" }]);
  expect(acquired.map(request => (request.album_ids as string[]).length)).toEqual([10, 10, 6]);
  expect(applied).toHaveLength(0);
  const apply = dialog.getByRole("button", { name: "Apply review" });
  await expect(apply).toBeDisabled();
  const add = dialog.getByRole("button", { name: "Add to Registry" });
  await expect(add).toHaveCount(26);
  await add.first().click();
  await expect(apply).toBeEnabled();

  await dialog.getByRole("button", { name: "Clear all" }).click();
  await expect(apply).toBeDisabled();
  await expect(dialog.getByText("0 albums selected")).toBeVisible();

  // An administrator selects two Releases across distinct evidence batches; all others stay untouched.
  await dialog.getByRole("button", { name: "Add to Registry" }).first().click();
  await expect(apply).toBeEnabled();
  await dialog.getByRole("button", { name: "Add to Registry" }).last().click();
  await expect(dialog.getByText("2 albums selected", { exact: true })).toBeVisible();
  await expect(dialog.getByText("24 not selected. Only selected albums will change.")).toBeVisible();
  expect(applied).toHaveLength(0);
  await apply.click();
  await expect(dialog.getByText(/Only selected Releases will change/)).toBeVisible();
  expect(applied).toHaveLength(0);
  await dialog.getByRole("button", { name: "Yes, apply review" }).click();
  await expect(dialog.getByText("Applied successfully")).toBeVisible();
  await expect(dialog.getByText("24 Releases ready for review")).toBeVisible();
  expect(applied).toHaveLength(2);
  for (const [index, id, evidence] of [[0, albumId, batchEvidence[0]], [1, laterAlbumId, batchEvidence[2]]] as const) {
    expect(applied[index]).toMatchObject({
      artist_id: artistId,
      mode: "apply",
      approved: true,
      evidence_assertion_id: evidence,
      selected_albums: [
        { apple_music_id: id, action: "canonicalize", additional_primary_artists: [] },
      ],
    });
  }
  for (const id of ids.filter(id => id !== albumId && id !== laterAlbumId)) {
    expect(JSON.stringify(applied)).not.toContain(id);
  }
  await expect(dialog.getByText("Untouched Preview Single")).toBeVisible();
});


/**
 * Exercise the actual Article Credit modal with a browser-shaped Data API
 * client. Only RPC responses are mocked; no Profile/Registry tables are read.
 */
test("Article Credit selects other existing writers and Registry Authors without creating new identities", async ({ page }) => {
  test.skip(process.env.WK_ARTICLE_CREDIT_UI_FIXTURE !== "1", "Run with isolated Article Credit browser fixture credentials");
  const versionId = "acf1b963-9e3e-4dbb-9c61-3fd85e6af339";
  const people = [
    {
      name: "WK Existing Writer",
      kind: "user",
      id: "18dd935d-d4f1-4a0a-a08f-c7b5d31943cf",
      path: "/people/wk-existing-writer",
      width: 1440,
    },
    {
      name: "WK Registry Author",
      kind: "registry_author",
      id: "721d8d0a-c0d7-4e2e-9f48-4a9976432ee1",
      path: "/people/wk-registry-author",
      width: 390,
    },
  ];
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  };

  for (const person of people) {
    const requests: Array<{ name: string; body: Record<string, unknown> }> = [];
    await page.setViewportSize({ width: person.width, height: 850 });
    await page.route("https://example.supabase.co/rest/v1/rpc/**", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      const name = new URL(route.request().url()).pathname.split("/").at(-1)!;
      const body = route.request().postDataJSON() as Record<string, unknown>;
      requests.push({ name, body });
      let response: Record<string, unknown>;
      if (name === "list_editorial_credit_picker_options") {
        response = {
          can_create_credit: true,
          roles: [
            { credit_role: "author", label: "Author" },
            { credit_role: "editor", label: "Editor" },
          ],
          parties: body.p_query ? [
            {
              party_kind: "person",
              resource_id: person.id,
              display_name: person.name,
              canonical_path: person.path,
              identity_kind: person.kind,
              available_credit_roles: [],
            },
          ] : [],
        };
      } else if (name === "resolve_editorial_credit") {
        response = {
          credit_id: "94123398-48e1-4a64-af11-c825e01ac050",
          party_kind: "person",
          party_resource_id: person.id,
          credit_role: "author",
          display_name: person.name,
          public_safe: false,
          created: false,
        };
      } else if (name === "attach_article_version_credit") {
        response = { attachment_id: "130351f1-78a5-4240-9f5f-3375cb961751" };
      } else {
        throw new Error("Unexpected Article Credit RPC: " + name);
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: cors,
        body: JSON.stringify(response),
      });
    });

    await page.goto("/test/ui-browser/fixtures/interaction.html");
    await page.getByRole("button", { name: "Open Article Credit acceptance" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a Governed Credit" });
    await expect(dialog.getByRole("radio", { name: /Existing writer or Author/ })).toBeVisible();
    await dialog.getByText("Existing writer or Author", { exact: true }).click();

    const search = dialog.getByRole("textbox", { name: "Find Person or Organization" });
    await search.fill(person.name);
    await dialog.getByRole("option", { name: new RegExp(person.name) }).click();
    await dialog.getByRole("button", { name: "Use This Person" }).click();
    await expect(dialog.getByText("Person and role selected.")).toBeVisible();
    await dialog.getByRole("button", { name: "Create and Attach Credit" }).click();
    await expect(page.getByText("Article Credit fixture attached")).toBeVisible();

    const resolved = requests.filter((r) => r.name === "resolve_editorial_credit");
    const attached = requests.filter((r) => r.name === "attach_article_version_credit");
    expect(resolved).toHaveLength(1);
    expect(resolved[0].body).toMatchObject({
      p_party_kind: "person",
      p_party_resource_id: person.id,
      p_credit_role: "author",
      p_public_safe: false,
    });
    expect(attached).toHaveLength(1);
    expect(attached[0].body).toMatchObject({
      p_article_version_id: versionId,
      p_credit_id: "94123398-48e1-4a64-af11-c825e01ac050",
      p_expected_credit_revision: 4,
      p_is_primary: false,
    });
    expect(requests.some((r) => r.name === "create_credit" ||
      r.name === "create_external_contributor")).toBe(false);
    await page.unroute("https://example.supabase.co/rest/v1/rpc/**");
  }
});
