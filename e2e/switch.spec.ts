import { expect, test } from "@playwright/test";

const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3010";

for (const platform of ["react", "html"]) {
  for (const locale of ["en", "fr"]) {
    test(`${platform} switch shapes, text and keyboard interaction in ${locale}`, async ({
      page,
    }) => {
      const initial = platform === "react" ? "html" : "react";
      await page
        .context()
        .addCookies([
          { name: "krakstack_docs_platform", value: initial, url: origin },
        ]);
      await page.goto(`${origin}/${locale}/docs/switch`);
      const preview = page.locator("[data-markdown-preview-tabs]");
      const name = platform === "react" ? "React" : "Effect UI HTML";
      const tab = preview.getByRole("tab", { name, exact: true });
      await expect
        .poll(async () => {
          await tab.click();
          return tab.getAttribute("aria-selected");
        })
        .toBe("true");
      const panel = preview.getByRole("tabpanel", { name, exact: true });
      const on = locale === "fr" ? "OUI" : "ON";
      const off = locale === "fr" ? "NON" : "OFF";
      for (const variant of ["rectangular", "rounded"]) {
        const switches = panel.locator(
          `[data-slot="switch"][data-variant="${variant}"]`,
        );
        const labelled = switches.first();
        const plain = switches.last();
        await expect(switches).toHaveCount(2);
        await expect(labelled).toHaveAccessibleName(/.+/);
        await expect(labelled).toHaveCSS("width", "56px");
        await expect(labelled).toHaveCSS("height", "28px");
        await expect(labelled.getByText(off, { exact: true })).toHaveCSS(
          "opacity",
          "1",
        );
        await labelled.focus();
        await page.keyboard.press("Space");
        await expect(labelled).toBeChecked();
        await expect(labelled.getByText(on, { exact: true })).toHaveCSS(
          "opacity",
          "1",
        );
        await expect(labelled.getByText(off, { exact: true })).toHaveCSS(
          "opacity",
          "0",
        );
        await expect(labelled.locator('[data-slot="switch-thumb"]')).toHaveCSS(
          "inset-inline-start",
          "31px",
        );
        // The rounded example supplies its own root classes.
        await labelled.click();
        await expect(labelled).not.toBeChecked();
        await expect(labelled.getByText(off, { exact: true })).toHaveCSS(
          "opacity",
          "1",
        );
        await expect(labelled.getByText(on, { exact: true })).toHaveCSS(
          "opacity",
          "0",
        );
        await expect(plain).toHaveText("");
        await expect(plain).toHaveAccessibleName(/.+/);
        await plain.click();
        await expect(plain).not.toBeChecked();
        const thumb = plain.locator('[data-slot="switch-thumb"]');
        await expect(thumb).toHaveCSS(
          "transition-property",
          "inset-inline-start",
        );
        await panel.getByRole("checkbox").uncheck();
        await expect(thumb).toHaveCSS("transition-duration", "0s");
        await panel.getByRole("checkbox").check();
        await expect(plain).not.toBeChecked();
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(thumb).toHaveCSS("transition-duration", "0s");
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
    });
  }
}
