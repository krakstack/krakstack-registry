import { expect, test, type Locator, type Page } from "@playwright/test";
import { reactPreview } from "./fixtures/registry-preview";

const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3003";

const openPreview = async (page: Page, renderer: string) => {
  await page.goto(`${origin}/en/docs/rich-text-editor`);
  const preview = page.locator("[data-markdown-preview-tabs]");
  const tab = preview.getByRole("tab", { name: renderer, exact: true });
  await expect
    .poll(async () => {
      await tab.click();
      return tab.getAttribute("aria-selected");
    })
    .toBe("true");
  return preview.getByRole("tabpanel", { name: renderer, exact: true });
};

const selectLayout = async (demo: Locator, name: string) => {
  const button = demo.getByRole("button", { name, exact: true });
  await expect
    .poll(async () => {
      await button.click();
      return button.getAttribute("aria-pressed");
    })
    .toBe("true");
};

const paste = (input: Locator, data: { text: string; html?: string }) =>
  input.evaluate((element, { text, html }) => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", text);
    if (html) clipboard.setData("text/html", html);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: clipboard,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, data);

for (const locale of ["en", "fr"]) {
  const french = locale === "fr";
  test(`rich text keeps selections, variable history, links and block formatting in ${locale}`, async ({
    page,
  }) => {
    await page.goto(`${origin}/${locale}/docs/rich-text-editor`);
    const demo = await reactPreview(page);
    const input = demo.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("Hello NAME!");
    // ProseMirror guards against focus-related selection resets. Wait for
    // observable keyboard selection, rather than sleeping through that guard.
    await expect
      .poll(async () => {
        await input.press("ControlOrMeta+A");
        await input.press("ArrowLeft");
        await input.press("Shift+ArrowRight");
        return input.evaluate(() => window.getSelection()?.toString());
      })
      .toBe("H");
    await input.press("ArrowLeft");
    for (let index = 0; index < 6; index++) await input.press("ArrowRight");
    for (let index = 0; index < 4; index++)
      await input.press("Shift+ArrowRight");
    const bold = demo.getByRole("button", {
      name: french ? "Gras" : "Bold",
      exact: true,
    });
    await bold.click();
    await expect(bold).toHaveAttribute("aria-pressed", "true");
    await demo
      .getByRole("button", {
        name: french ? "Insérer une variable" : "Insert variable",
        exact: true,
      })
      .click();
    await page
      .getByRole("menuitem", {
        name: french ? "Prénom" : "First name",
        exact: true,
      })
      .click();
    await expect(input).not.toContainText("NAME");
    await expect(input).toContainText(french ? "{{Prénom}}" : "{{First name}}");
    await expect(input).toBeFocused();
    await input.press("Backspace");
    await expect(input).not.toContainText("{{");
    await input.press("ControlOrMeta+z");
    await expect(input).toContainText(french ? "{{Prénom}}" : "{{First name}}");
    await input.press("ControlOrMeta+Shift+z");
    await expect(input).not.toContainText("{{");

    await input.fill("Safe link");
    await input.press("ControlOrMeta+A");
    await demo
      .getByRole("button", { name: french ? "Lien" : "Link", exact: true })
      .click();
    const linkEditor = page.getByRole("dialog", {
      name: french ? "Lien" : "Link",
      exact: true,
    });
    const url = linkEditor.getByRole("textbox", {
      name: french ? "URL du lien" : "Link URL",
      exact: true,
    });
    await url.fill("javascript:alert(1)");
    await linkEditor
      .getByRole("button", {
        name: french ? "Appliquer" : "Apply",
        exact: true,
      })
      .click();
    await expect(url).toHaveAttribute("aria-invalid", "true");
    await url.fill("https://example.com");
    await url.press("Enter");
    await expect(
      input.getByRole("link", { name: "Safe link", exact: true }),
    ).toHaveAttribute("href", "https://example.com");
    await expect(input).toBeFocused();
    await input.getByRole("link", { name: "Safe link", exact: true }).click({
      position: { x: 15, y: 8 },
    });
    await expect
      .poll(() => input.evaluate(() => window.getSelection()?.isCollapsed))
      .toBe(true);
    await demo
      .getByRole("button", { name: french ? "Lien" : "Link", exact: true })
      .click();
    await expect(url).toHaveValue("https://example.com");
    await url.fill("https://example.com/updated");
    await linkEditor
      .getByRole("button", {
        name: french ? "Appliquer" : "Apply",
        exact: true,
      })
      .click();
    await expect(
      input.getByRole("link", { name: "Safe link", exact: true }),
    ).toHaveAttribute("href", "https://example.com/updated");

    await demo
      .getByRole("button", {
        name: french ? "Titre 2" : "Heading 2",
        exact: true,
      })
      .click();
    await expect(
      input.getByRole("heading", { name: "Safe link", exact: true }),
    ).toBeVisible();
    await expect(input).toBeFocused();
    if (!french) {
      await demo
        .getByRole("button", { name: "Paragraph", exact: true })
        .click();
      await demo
        .getByRole("button", { name: "Task list", exact: true })
        .click();
      const task = input.getByRole("checkbox", { name: "Toggle task" });
      await task.click();
      await expect(task).toBeChecked();
    }
  });
}

for (const renderer of ["React", "Effect UI HTML"]) {
  test(`pastes Markdown with bare tasks and intact code in ${renderer}`, async ({
    page,
  }) => {
    const demo = await openPreview(page, renderer);
    const input = demo.getByRole("textbox", { name: "Message", exact: true });
    const markdown = demo.getByRole("region", { name: "Rendered Markdown" });
    const heading = { name: "Quarterly update", level: 1, exact: true };
    const literal = "# Quarterly update";
    await input.fill(literal);
    await expect(markdown.getByText(literal, { exact: true })).toBeVisible();
    await expect(markdown.getByRole("heading", heading)).toHaveCount(0);

    await input.press("ControlOrMeta+A");
    await paste(input, {
      text: [
        "# Quarterly update",
        "",
        "Copy the Markdown below",
        "",
        "[ ] Pending task",
        "",
        "[x] Completed task",
        "  [x] Nested task",
        "",
        "````text",
        "first",
        "```",
        "last",
        "````",
        "",
        "Write in the editor",
      ].join("\n"),
    });

    const code = "first\n```\nlast";
    for (const surface of [input, markdown]) {
      await expect(surface.getByRole("heading", heading)).toBeVisible();
      const tasks = surface.getByRole("checkbox");
      await expect(tasks).toHaveCount(3);
      await expect(tasks.nth(0)).not.toBeChecked();
      await expect(tasks.nth(1)).toBeChecked();
      await expect(tasks.nth(2)).toBeChecked();
      await expect(
        surface.getByRole("listitem").filter({
          has: page.getByRole("list"),
        }),
      ).toContainText("Nested task");
      await expect(surface.locator("pre")).toHaveText(code);
      await expect(
        surface.getByText("Write in the editor", { exact: true }),
      ).toBeVisible();
    }
    await input.getByRole("checkbox").first().click();
    await expect(markdown.getByRole("checkbox").first()).toBeChecked();
    await input.press("ControlOrMeta+z");
    await expect(markdown.getByRole("checkbox").first()).not.toBeChecked();
    await input.press("ControlOrMeta+z");
    await expect(input).toHaveText(literal);
    await expect(markdown.getByText(literal, { exact: true })).toBeVisible();
  });

  test(`pastes checkboxes and links copied from a page in ${renderer}`, async ({
    page,
  }) => {
    const demo = await openPreview(page, renderer);
    const input = demo.getByRole("textbox", { name: "Message", exact: true });
    const markdown = demo.getByRole("region", { name: "Rendered Markdown" });
    const text =
      "Copy the Markdown below\n\n\n\n\n[ ] dfdafd\n\n\n\n[ ] fadfdafdaf";
    for (const html of [
      "<p>Copy the Markdown below</p><p>[ ] dfdafd</p><p>[ ] fadfdafdaf</p>",
      `<pre><code class="language-text">${text}</code></pre>`,
    ]) {
      await input.fill("");
      await paste(input, { text, html });
      const tasks = input.getByRole("checkbox");
      await expect(tasks).toHaveCount(2);
      await expect(tasks.first()).not.toBeChecked();
      await expect(tasks.last()).not.toBeChecked();
      await expect(input.getByText("Copy the Markdown below")).toBeVisible();
    }

    await input.getByRole("checkbox").last().click();
    await expect(markdown.getByRole("checkbox").last()).toBeChecked();
    await input.press("ControlOrMeta+A");
    const copiedText = await input.evaluate((element) => {
      const clipboard = new DataTransfer();
      element.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData: clipboard,
          bubbles: true,
          cancelable: true,
        }),
      );
      return clipboard.getData("text/plain");
    });
    expect(copiedText).toContain("- [ ] dfdafd\n- [x] fadfdafdaf");

    const renderedTasks = await markdown
      .locator("[data-markdown-prose]")
      .innerHTML();
    await input.fill("");
    await paste(input, {
      text: "Copy the Markdown below\n\n dfdafd\n fadfdafdaf",
      html: renderedTasks,
    });
    await expect(input.getByRole("checkbox")).toHaveCount(2);
    await expect(input.getByRole("checkbox").first()).not.toBeChecked();
    await expect(input.getByRole("checkbox").last()).toBeChecked();

    for (const html of [
      '<ul><li><p>[ ] <a href="https://example.com">Notion task</a></p><ul><li><span>[x] Nested task</span></li></ul></li><li>A regular bullet</li></ul>',
      '<ul class="to-do-list"><li><div class="checkbox checkbox-off"></div><span><a href="https://example.com">Notion task</a></span><ul class="to-do-list"><li><div class="checkbox checkbox-on"></div><span>Nested task</span></li></ul></li><li>A regular bullet</li></ul>',
    ]) {
      await input.fill("");
      await paste(input, {
        text: "Notion task\nNested task\nA regular bullet",
        html,
      });
      const tasks = input.getByRole("checkbox");
      await expect(tasks).toHaveCount(2);
      await expect(tasks.first()).not.toBeChecked();
      await expect(tasks.last()).toBeChecked();
      await expect(
        input.getByRole("link", { name: "Notion task" }),
      ).toHaveAttribute("href", "https://example.com");
      await expect(
        input.getByRole("listitem").filter({ has: page.getByRole("list") }),
      ).toContainText("Nested task");
      await expect(input.getByText("A regular bullet")).toBeVisible();
    }

    await input.fill("");
    const url = "http://example.com";
    await paste(input, {
      text: `[Example site](${url}) and [Details](#details)`,
      html: `<p>[Example site](<a href="${url}/">${url}</a>) and [Details](#details)</p>`,
    });
    for (const surface of [input, markdown]) {
      await expect(
        surface.getByRole("link", { name: "Example site", exact: true }),
      ).toHaveAttribute("href", url);
      await expect(
        surface.getByRole("link", { name: "Details", exact: true }),
      ).toHaveAttribute("href", "#details");
    }

    await input.fill("");
    await paste(input, {
      text: "Read the guide",
      html: '<p><a href="/docs"><strong>Read the guide</strong></a></p>',
    });
    for (const surface of [input, markdown]) {
      await expect(
        surface.getByRole("link", { name: "Read the guide", exact: true }),
      ).toHaveAttribute("href", "/docs");
    }
  });

  test(`compact mode hides the toolbar and preserves undo history in ${renderer}`, async ({
    page,
  }) => {
    const demo = await openPreview(page, renderer);
    const input = demo.getByRole("textbox", { name: "Message", exact: true });
    const toolbar = demo.getByRole("group", { name: "Text formatting" });
    const linkUrl = page
      .getByRole("dialog", { name: "Link", exact: true })
      .getByRole("textbox", { name: "Link URL" });
    const link = toolbar.getByRole("button", { name: "Link", exact: true });
    const previousText = await input.innerText();

    await expect(link).toBeEnabled();
    await input.fill("Edited message");
    await link.click();
    await expect(linkUrl).toBeVisible();
    await selectLayout(demo, "Compact");
    await expect(toolbar).toHaveCount(0);
    await expect(linkUrl).toHaveCount(0);
    await expect(input).toHaveText("Edited message");
    await input.press("ControlOrMeta+z");
    await expect(input).toHaveText(previousText);

    await selectLayout(demo, "Standard");
    await expect(linkUrl).toHaveCount(0);
    await toolbar.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(input).toHaveText("Edited message");
  });

  test(`compact formatting follows the selection and dismisses in ${renderer}`, async ({
    page,
  }) => {
    const demo = await openPreview(page, renderer);
    const input = demo.getByRole("textbox", { name: "Message", exact: true });
    const markdown = demo.getByRole("region", { name: "Rendered Markdown" });
    const toolbar = page.getByRole("group", {
      name: "Text formatting",
      exact: true,
    });
    await selectLayout(demo, "Compact");
    await input.fill("");
    await expect(toolbar).toBeVisible();
    await input.fill("Selected words");
    await expect(toolbar).toHaveCount(0);
    const selection = await input
      .getByText("Selected words", { exact: true })
      .evaluate((paragraph) => {
        const range = paragraph.ownerDocument.createRange();
        range.selectNodeContents(paragraph);
        const { left, right, top, height } = range.getBoundingClientRect();
        return { start: left + 1, end: right - 1, y: top + height / 2 };
      });
    await page.mouse.move(selection.start, selection.y);
    await page.mouse.down();
    await page.mouse.move(selection.end, selection.y, { steps: 16 });
    await expect
      .poll(() => page.evaluate(() => getSelection()?.toString()))
      .toBe("Selected words");
    await expect(toolbar).toHaveCount(0);
    await page.mouse.up();
    const popup = page.getByRole("dialog", { name: "Text formatting" });
    await expect(popup).toHaveCSS("opacity", "1");
    await expect(toolbar).toBeInViewport();
    await input.press("Escape");
    await expect(toolbar).toHaveCount(0);
    await input.press("ArrowRight");
    await input.press("Shift+ArrowLeft");
    await expect(toolbar).toBeVisible();
    await input.press("ControlOrMeta+A");
    await toolbar
      .getByRole("button", { name: "Heading 1", exact: true })
      .click();
    await expect(
      input.getByRole("heading", { name: "Selected words", level: 1 }),
    ).toBeVisible();
    await expect(
      markdown.getByRole("heading", { name: "Selected words", level: 1 }),
    ).toBeVisible();
    await toolbar.getByRole("button", { name: "Bold", exact: true }).click();
    await expect(
      toolbar.getByRole("button", { name: "Bold", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await toolbar.getByRole("button", { name: "Link", exact: true }).click();
    const linkEditor = page.getByRole("dialog", { name: "Link", exact: true });
    const linkUrl = linkEditor.getByRole("textbox", { name: "Link URL" });
    await expect(linkUrl).toBeFocused();
    await linkUrl.fill("invalid");
    await linkUrl.press("Enter");
    await expect(linkUrl).toHaveAccessibleDescription(
      "Enter a web link, page path, or mailto link.",
    );
    await linkUrl.fill("https://example.com/detail");
    await linkUrl.press("Enter");
    await expect(linkEditor).toHaveCount(0);
    for (const surface of [input, markdown])
      await expect(
        surface.getByRole("link", { name: "Selected words", exact: true }),
      ).toHaveAttribute("href", "https://example.com/detail");
    await toolbar
      .getByRole("button", { name: "Insert variable", exact: true })
      .click();
    const firstName = page.getByRole("menuitem", {
      name: "First name",
      exact: true,
    });
    await expect(
      firstName.getByText("{{firstName}}", { exact: true }),
    ).toBeVisible();
    await firstName.click();
    await expect(input).toHaveText("{{First name}}");
    await expect(markdown.getByText("Alex", { exact: true })).toBeVisible();
    await expect(input).toBeFocused();
    await expect(toolbar).toHaveCount(0);

    await input.fill("Scroll selection");
    await input.press("ControlOrMeta+A");
    await expect(popup).toHaveCSS("opacity", "1");
    await page.evaluate(() =>
      window.scrollBy({ top: 80, behavior: "instant" }),
    );
    await expect(toolbar).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => getSelection()?.toString()))
      .toBe("Scroll selection");
  });

  test(`typed list shortcuts create lists without opening compact formatting in ${renderer}`, async ({
    page,
  }) => {
    const demo = await openPreview(page, renderer);
    const input = demo.getByRole("textbox", { name: "Message", exact: true });
    const toolbar = page.getByRole("group", {
      name: "Text formatting",
      exact: true,
    });
    await selectLayout(demo, "Compact");

    for (const { marker, tag, checkboxes } of [
      { marker: "- ", tag: "ul", checkboxes: 0 },
      { marker: "1. ", tag: "ol", checkboxes: 0 },
      { marker: "- [] ", tag: "ul", checkboxes: 1 },
    ]) {
      await input.fill("");
      await expect(toolbar).toBeVisible();
      await input.pressSequentially(marker);
      await expect(input.locator(tag)).toHaveCount(1);
      await expect(input.getByRole("checkbox")).toHaveCount(checkboxes);
      const items = input.getByRole("listitem");
      await expect(items).toHaveCount(1);
      await expect(toolbar).toHaveCount(0);

      await input.pressSequentially("Item");
      await input.press("Shift+ArrowLeft");
      await expect(toolbar).toBeVisible();
      await input.press("ArrowRight");
      await input.press("Enter");
      await expect(items).toHaveCount(2);
      await expect(toolbar).toHaveCount(0);

      await input.press("Enter");
      await expect(items).toHaveCount(1);
      await expect(toolbar).toBeVisible();
    }
  });

  for (const { kind, marker, checkboxes } of [
    { kind: "bullet", marker: "- ", checkboxes: 0 },
    { kind: "task", marker: "[] ", checkboxes: 1 },
  ]) {
    test(`typing a ${kind} shortcut on item two changes only that item in ${renderer}`, async ({
      page,
    }) => {
      const demo = await openPreview(page, renderer);
      const input = demo.getByRole("textbox", { name: "Message", exact: true });
      await input.fill("");
      await paste(input, { text: "1. First\n2. Second\n3. Third" });
      await expect(input.getByRole("listitem")).toHaveText([
        "First",
        "Second",
        "Third",
      ]);
      await input.getByText("Second", { exact: true }).click();
      await input.press("Home");
      await input.pressSequentially(marker);
      await expect(input.locator("ol").first()).toHaveText("First");
      await expect(input.locator("ul").locator("p")).toHaveText("Second");
      await expect(input.getByRole("checkbox")).toHaveCount(checkboxes);
      await expect(input.locator("ol").last()).toHaveText("Third");
      await expect(input.locator("ol").last()).toHaveAttribute("start", "3");
    });
  }
}
