import {
  devices,
  expect,
  test,
  type Locator,
  type Page,
} from "@playwright/test";

const origin = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3013";
const platforms = ["React", "Effect UI HTML"] as const;
type Platform = (typeof platforms)[number];

const openDemo = async (page: Page, platform: Platform) => {
  await page.context().addCookies([
    {
      name: "krakstack_docs_platform",
      value: platform === "React" ? "react" : "html",
      url: origin,
    },
  ]);
  await page.goto(`${origin}/en/docs/markdown-input`);
  const demo = page
    .locator("[data-markdown-preview-tabs]")
    .getByRole("tabpanel", { name: platform, exact: true });
  const input = demo.getByRole("textbox", { name: "Document", exact: true });
  await expect(input).toBeEditable();
  return { demo, input, source: demo.locator("figure pre") };
};

const layoutButton = (demo: Locator, name: "Standard" | "Compact") =>
  demo
    .getByRole("group", { name: "Editor layout" })
    .getByRole("button", { name, exact: true });

const sendClipboardEvent = (
  input: Locator,
  type: "copy" | "cut" | "paste",
  data: Record<string, string> = {},
) =>
  input.evaluate(
    (editor, { type, data }) => {
      const clipboardData = new DataTransfer();
      for (const [format, value] of Object.entries(data))
        clipboardData.setData(format, value);
      const event = new ClipboardEvent(type, {
        bubbles: true,
        cancelable: true,
      });
      // Firefox strips data passed to the synthetic ClipboardEvent constructor.
      Object.defineProperty(event, "clipboardData", { value: clipboardData });
      editor.dispatchEvent(event);
      return {
        text: clipboardData.getData("text/plain"),
        markdown: clipboardData.getData("text/markdown"),
      };
    },
    { type, data },
  );

const pasteMarkdown = (input: Locator, text: string, html = "") =>
  sendClipboardEvent(input, "paste", { "text/plain": text, "text/html": html });

for (const platform of platforms) {
  test.describe(`${platform} mobile editing`, () => {
    const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } =
      devices["Pixel 7"];
    test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });

    test("handles auto-capitalized mobile Return and keeps list history separate across document resets", async ({
      browserName,
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const toolbar = demo.getByRole("group", { name: "Text formatting" });
      const paragraph = toolbar.getByRole("button", {
        name: "Paragraph",
        exact: true,
      });
      const placeCaret = (atEnd: boolean) =>
        input
          .getByRole("listitem")
          .last()
          .evaluate((item, atEnd) => {
            const text = document
              .createTreeWalker(item, NodeFilter.SHOW_TEXT)
              .nextNode();
            if (text instanceof Text)
              getSelection()?.collapse(text, atEnd ? text.length : 6);
          }, atEnd);
      const returnFromKeyboard = (autoCapitalized = false) =>
        input.evaluate((editor, autoCapitalized) => {
          if (
            autoCapitalized &&
            !editor.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Enter",
                shiftKey: true,
                bubbles: true,
                cancelable: true,
              }),
            )
          )
            return false;
          return !editor.dispatchEvent(
            new InputEvent("beforeinput", {
              inputType: "insertParagraph",
              bubbles: true,
              cancelable: true,
            }),
          );
        }, autoCapitalized);

      for (const [format, before, after] of [
        ["Bulleted list", "- First second", "- First\n- second"],
        ["Numbered list", "1. First second", "1. First\n2. second"],
        ["Task list", "- [ ] First second", "- [ ] First\n- [ ] second"],
      ]) {
        await demo
          .getByRole("button", { name: "Reset document", exact: true })
          .tap();
        await expect(
          input.getByRole("heading", { name: "A short note" }),
        ).toBeVisible();
        await expect(
          toolbar.getByRole("button", { name: "Undo", exact: true }),
        ).toBeDisabled();
        await input.fill("First second");
        await paragraph.tap();
        await toolbar.getByRole("button", { name: format, exact: true }).tap();
        await expect(source).toHaveText(before);
        await placeCaret(false);
        expect(await returnFromKeyboard(true)).toBe(true);
        await expect(source).toHaveText(after);
        await toolbar.getByRole("button", { name: "Undo", exact: true }).tap();
        // WebKit can group the split with earlier edits in the same undo step.
        if (browserName === "webkit")
          await expect(source).not.toHaveText(after);
        else await expect(source).toHaveText(before);
        await expect(source).not.toContainText("Outside");
        await toolbar.getByRole("button", { name: "Redo", exact: true }).tap();
        await expect(source).toHaveText(after);

        await placeCaret(true);
        expect(await returnFromKeyboard()).toBe(true);
        await expect(input.getByRole("listitem")).toHaveCount(3);
        expect(await returnFromKeyboard()).toBe(true);
        await expect(input.getByRole("listitem")).toHaveCount(2);
        if (browserName !== "webkit") {
          await toolbar
            .getByRole("button", { name: "Undo", exact: true })
            .tap();
          await expect(input.getByRole("listitem")).toHaveCount(3);
          await toolbar
            .getByRole("button", { name: "Redo", exact: true })
            .tap();
          await expect(input.getByRole("listitem")).toHaveCount(2);
        }
        await page.keyboard.insertText("Outside");
        await expect(source).toHaveText(`${after}\n\nOutside`);
      }
    });

    test("continues a list loaded from Markdown", async ({ page }) => {
      const { input, source } = await openDemo(page, platform);
      const items = input.getByRole("listitem");
      await expect(items).toHaveCount(2);
      await input.focus();
      await items.last().evaluate((item) => {
        const text = document
          .createTreeWalker(item, NodeFilter.SHOW_TEXT)
          .nextNode();
        if (text instanceof Text) getSelection()?.collapse(text, text.length);
      });
      await input.press("Enter");
      await expect(items).toHaveCount(3);
      await page.keyboard.insertText("New item");
      await expect(items.last()).toHaveText("New item");
      await expect(source).toContainText("\n- New item");
    });

    test("round-trips hard breaks in list items and paragraphs", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const item = input.getByRole("listitem");
      const preview = demo.getByRole("region", { name: "Rendered Markdown" });
      await input.fill("One placeholder");
      await demo.getByRole("button", { name: "Paragraph", exact: true }).tap();
      await demo
        .getByRole("button", { name: "Bulleted list", exact: true })
        .tap();
      await expect(source).toHaveText("- One placeholder");
      await item.evaluate((element) => {
        const text = document
          .createTreeWalker(element, NodeFilter.SHOW_TEXT)
          .nextNode();
        if (text instanceof Text)
          getSelection()?.setBaseAndExtent(text, 3, text, text.length);
      });
      await input.press("Shift+Enter");
      await expect(item).toHaveCount(1);
      await expect(source).toHaveText("- One");
      await page.keyboard.insertText("Two");
      await expect(source).toHaveText("- One\\\n  Two");
      await expect(preview.getByRole("listitem").locator("br")).toHaveCount(1);

      const handled = await item.evaluate((element) => {
        const text = element.lastChild;
        if (!(text instanceof Text))
          throw new Error("Missing text after the hard break");
        getSelection()?.collapse(text, 1);
        return !element.dispatchEvent(
          new InputEvent("beforeinput", {
            inputType: "insertLineBreak",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      expect(handled).toBe(true);
      await page.keyboard.insertText("x");
      await expect(source).toHaveText("- One\\\n  T\\\n  xwo");
      await expect(preview.getByRole("listitem").locator("br")).toHaveCount(2);

      await demo
        .getByRole("button", { name: "Reset document", exact: true })
        .tap();
      await expect(
        input.getByRole("heading", { name: "A short note" }),
      ).toBeVisible();
      await input.fill("First line");
      await demo.getByRole("button", { name: "Paragraph", exact: true }).tap();
      await input
        .locator("p")
        .evaluate((paragraph) =>
          getSelection()?.collapse(paragraph, paragraph.childNodes.length),
        );
      await input.press("Shift+Enter");
      await input.press("Shift+Enter");
      await page.keyboard.insertText("Third line");
      await expect(source).toHaveText("First line\\\n\\\nThird line");
      await expect(preview.locator("p")).toHaveCount(1);
      await expect(preview.locator("p br")).toHaveCount(2);
    });

    test("keeps the selection toolbar next to the text during scroll and formats on tap", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const tools = demo.getByRole("group", { name: "Selection formatting" });
      await input.fill("Format this text");
      await demo.getByRole("button", { name: "Paragraph", exact: true }).tap();
      await layoutButton(demo, "Compact").tap();
      await input.focus();
      const selectText = () =>
        input.evaluate((editor) => {
          const text = document
            .createTreeWalker(editor, NodeFilter.SHOW_TEXT)
            .nextNode();
          if (text) getSelection()?.setBaseAndExtent(text, 0, text, 6);
        });
      await selectText();
      await expect(tools).toBeVisible();

      // Measure in the same turn as scrolling, before the editor can handle
      // a scroll event or render again.
      const scroll = await tools.evaluate((bar) => {
        const selection = getSelection();
        if (!selection?.rangeCount) throw new Error("Missing text selection");
        const range = selection.getRangeAt(0);
        const gap = () => {
          const selectionBox = range.getBoundingClientRect();
          const toolbar = bar.getBoundingClientRect();
          return toolbar.top - selectionBox.bottom;
        };
        const before = { top: bar.getBoundingClientRect().top, gap: gap() };
        window.scrollBy({ top: 60, behavior: "instant" });
        const after = { top: bar.getBoundingClientRect().top, gap: gap() };
        return { before, after };
      });
      expect(scroll.before.gap).toBeGreaterThanOrEqual(19);
      expect(scroll.before.gap).toBeLessThan(80);
      expect(scroll.before.top - scroll.after.top).toBeGreaterThan(40);
      expect(scroll.after.gap).toBeCloseTo(scroll.before.gap);

      // Simulate the keyboard leaving too little space below the selection.
      await tools.evaluate(() => {
        const viewport = window.visualViewport;
        const range = getSelection()?.getRangeAt(0);
        if (!viewport || !range) throw new Error("Missing selection viewport");
        Object.defineProperty(viewport, "height", {
          configurable: true,
          value: range.getBoundingClientRect().bottom + 10 - viewport.offsetTop,
        });
        viewport.dispatchEvent(new Event("resize"));
      });
      await expect
        .poll(() =>
          tools.evaluate((bar) => {
            const range = getSelection()?.getRangeAt(0);
            if (!range) throw new Error("Missing text selection");
            return (
              range.getBoundingClientRect().top -
              bar.getBoundingClientRect().bottom
            );
          }),
        )
        .toBeGreaterThanOrEqual(40);
      await tools.evaluate(() => {
        const viewport = window.visualViewport;
        if (!viewport) throw new Error("Missing selection viewport");
        Reflect.deleteProperty(viewport, "height");
        viewport.dispatchEvent(new Event("resize"));
      });

      await tools
        .getByRole("button", { name: "Insert variable", exact: true })
        .tap();
      const picker = demo.getByRole("listbox", { name: "Insert variable" });
      await expect(picker).toBeVisible();
      await input.press("Escape");
      await expect(picker).toHaveCount(0);
      await input.evaluate(() => getSelection()?.collapseToStart());
      await selectText();
      await tools.getByRole("button", { name: "Bold", exact: true }).tap();
      await expect(input).toBeFocused();
      await expect(source).toHaveText("**Format** this text");
    });
  });

  test(`${platform} moves the slash hint with the caret in an empty document`, async ({
    page,
  }) => {
    const { demo, input } = await openDemo(page, platform);
    const hint = demo.getByText("Press / for options", { exact: true });
    const rootHintVisible = () =>
      input.evaluate((element) => {
        const style = getComputedStyle(element, "::before");
        return (
          style.display !== "none" &&
          style.content.includes("Press / for options")
        );
      });

    await input.fill("");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.blur();
    await expect.poll(rootHintVisible).toBe(true);
    await input.press("Space");
    await expect.poll(rootHintVisible).toBe(false);
    await expect(hint).toHaveCount(0);
    await expect(demo.locator("figure pre")).toHaveText("");
    await input.press("Backspace");
    await expect
      .poll(async () => (await rootHintVisible()) || (await hint.isVisible()))
      .toBe(true);

    await input.press("Enter");
    await expect(hint).toBeVisible();
    const hintTop = () =>
      hint.evaluate((element) => element.getBoundingClientRect().top);
    const secondLine = await hintTop();
    const firstLine = await input.evaluate(
      (element) =>
        element.getBoundingClientRect().top +
        parseFloat(getComputedStyle(element).paddingTop),
    );
    expect(secondLine).toBeGreaterThan(firstLine);
    await input.press("Enter");
    await expect.poll(hintTop).toBeGreaterThan(secondLine);
    await input.press("ArrowUp");
    await expect.poll(hintTop).toBeCloseTo(secondLine);
    await input.press("Space");
    await expect(hint).toHaveCount(0);
    await expect.poll(rootHintVisible).toBe(false);
    await input.press("Backspace");
    await expect.poll(hintTop).toBeCloseTo(secondLine);
    await input.press("/");
    await expect(
      demo.getByRole("listbox", { name: "Insert content" }),
    ).toBeVisible();
    await expect(hint).toHaveCount(0);
  });

  test(`${platform} keeps links when applying inline code and dismisses the variable picker with Escape`, async ({
    page,
  }) => {
    const { demo, input } = await openDemo(page, platform);
    const toolbar = demo.getByRole("group", {
      name: "Text formatting",
      exact: true,
    });
    const linkUrl = demo.getByRole("textbox", { name: "Link URL" });
    await input.fill("");
    await toolbar.getByRole("button", { name: "Link", exact: true }).click();
    await expect(linkUrl).toBeFocused();
    const [editorBounds, popupBounds] = await Promise.all([
      input.boundingBox(),
      demo.locator("[data-markdown-link-form]").boundingBox(),
    ]);
    expect(popupBounds?.y).toBeGreaterThan(editorBounds?.y ?? Infinity);
    expect(popupBounds?.x).toBeGreaterThanOrEqual(editorBounds?.x ?? Infinity);
    await demo.getByRole("button", { name: "Cancel", exact: true }).click();

    await input.fill("Some linked code here");
    await toolbar
      .getByRole("button", { name: "Paragraph", exact: true })
      .click();
    await input.locator("p").evaluate((paragraph) => {
      const text = paragraph.firstChild;
      if (text) getSelection()?.setBaseAndExtent(text, 5, text, 16);
    });
    await toolbar.getByRole("button", { name: "Link", exact: true }).click();
    await linkUrl.fill("https://example.com");
    await demo.getByRole("button", { name: "Apply", exact: true }).click();
    const link = input.getByRole("link", { name: "linked code" });
    await expect(link).toBeVisible();
    await input.locator("p").evaluate((paragraph) => {
      getSelection()?.collapse(paragraph, paragraph.childNodes.length);
    });
    await link.click();
    await expect(linkUrl).toBeVisible();
    await toolbar
      .getByRole("button", { name: "Insert variable", exact: true })
      .click();
    const picker = demo.getByRole("listbox", { name: "Insert variable" });
    await expect(picker).toBeVisible();
    await input.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(linkUrl).toHaveCount(0);

    await link.evaluate((element) => {
      getSelection()?.selectAllChildren(element);
    });
    await toolbar
      .getByRole("button", { name: "Inline code", exact: true })
      .click();
    await expect(link.locator("code")).toHaveText("linked code");
    await expect(demo.locator("figure pre")).toHaveText(
      "Some [`linked code`](https://example.com) here",
    );
  });

  test(`${platform} can turn inline code off from a selection or caret`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    await input.fill("Wrap x<&y here");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await layoutButton(demo, "Compact").click();
    await input.focus();
    await input
      .getByText("Wrap x<&y here", { exact: true })
      .evaluate((paragraph) => {
        const text = paragraph.firstChild;
        if (text) getSelection()?.setBaseAndExtent(text, 5, text, 9);
      });
    const inlineCode = demo
      .getByRole("group", { name: "Selection formatting" })
      .getByRole("button", { name: "Inline code", exact: true });
    await inlineCode.click();
    await expect(inlineCode).toHaveAttribute("aria-pressed", "true");
    await expect(source).toHaveText("Wrap `x<&y` here");
    await inlineCode.click();
    await expect(source).toHaveText("Wrap x\\<\\&y here");
    await expect(inlineCode).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(source).toHaveText("Wrap `x<&y` here");
    await layoutButton(demo, "Standard").click();
    await input.focus();
    await input.locator("code").evaluate((code) => {
      if (code.firstChild) getSelection()?.collapse(code.firstChild, 2);
    });
    const toolbarCode = demo
      .getByRole("group", { name: "Text formatting" })
      .getByRole("button", { name: "Inline code", exact: true });
    await expect(toolbarCode).toHaveAttribute("aria-pressed", "true");
    await toolbarCode.click();
    await expect(source).toHaveText("Wrap x\\<\\&y here");
    await page.keyboard.type("!");
    await expect(input).toHaveText("Wrap x<!&y here");
  });

  test(`${platform} inserts literal variables from the toolbar and slash menu`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    await input.fill("Hello ");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.press("End");
    const toolbarButton = demo
      .getByRole("group", { name: "Text formatting", exact: true })
      .getByRole("button", { name: "Insert variable", exact: true });
    await expect(toolbarButton).toHaveAttribute("aria-pressed", "false");
    await toolbarButton.click();
    await expect(toolbarButton).toHaveAttribute("aria-pressed", "true");
    const picker = demo.getByRole("listbox", {
      name: "Insert variable",
      exact: true,
    });
    const expectBelow = (trigger: Locator) =>
      expect
        .poll(async () => {
          const [button, menu] = await Promise.all([
            trigger.boundingBox(),
            picker.boundingBox(),
          ]);
          return button && menu
            ? Math.abs(menu.y - button.y - button.height - 5)
            : Infinity;
        })
        .toBeLessThan(2);
    await expectBelow(toolbarButton);
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(
      picker.getByRole("option", { name: "First name" }),
    ).toBeVisible();
    await page.keyboard.type("first_name");
    await expect(picker.getByRole("option")).toHaveCount(1);
    await expect(
      picker.getByRole("option", { name: "First name" }),
    ).toBeVisible();
    await expect(source).toHaveText("Hello");
    await input.press("Enter");
    await expect(source).toHaveText("Hello {{first_name}}");
    await input.press("Enter");
    const hint = demo.getByText("Press / for options", { exact: true });
    await expect(hint).toBeVisible();
    await page.keyboard.type("/");
    const slashMenu = demo.getByRole("listbox", { name: "Insert content" });
    await expect(
      slashMenu.getByRole("option", { name: "Heading 1" }),
    ).toBeVisible();
    await expect(
      slashMenu.getByRole("option", { name: "First name" }),
    ).toBeVisible();
    await page.keyboard.type("first_name");
    await expect(hint).toHaveCount(0);
    await slashMenu.getByRole("option", { name: "First name" }).click();
    await expect(source).toHaveText("Hello {{first_name}}\n\n{{first_name}}");
    await input.press("ControlOrMeta+z");
    await expect(source).toHaveText("Hello {{first_name}}\n\n/first\\_name");

    await layoutButton(demo, "Compact").click();
    await expect(toolbarButton).toHaveCount(0);
    await expect(source).toHaveText("Hello {{first_name}}\n\n/first\\_name");
    await input.fill("Hello name");
    await input.press("End");
    for (let index = 0; index < 4; index++)
      await input.press("Shift+ArrowLeft");
    const selectionButton = demo
      .getByRole("group", { name: "Selection formatting", exact: true })
      .getByRole("button", { name: "Insert variable", exact: true });
    await selectionButton.click();
    await expectBelow(selectionButton);
    await expect(picker.getByRole("option")).toHaveCount(1);
    await picker.getByRole("option", { name: "First name" }).click();
    await expect(source).toHaveText("Hello {{first_name}}");
  });

  test(`${platform} exposes heading levels, block tools, and history in the toolbar`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const toolbar = demo.getByRole("group", {
      name: "Text formatting",
      exact: true,
    });
    const button = (name: string) =>
      toolbar.getByRole("button", { name, exact: true });
    await input
      .getByRole("heading", { name: "A short note", level: 2 })
      .click();
    await expect(button("Heading 2")).toHaveAttribute("aria-pressed", "true");

    await input.fill("Title");
    for (const level of [1, 2, 3]) {
      await button(`Heading ${level}`).click();
      await expect(
        input.getByRole("heading", { name: "Title", level }),
      ).toBeVisible();
      await expect(source).toHaveText(`${"#".repeat(level)} Title`);
    }
    await button("Undo").click();
    await expect(source).toHaveText("## Title");
    await button("Redo").click();
    await expect(source).toHaveText("### Title");
    await expect(button("Heading 3")).toHaveAttribute("aria-pressed", "true");

    await button("Paragraph").click();
    await expect(button("Heading 3")).toHaveAttribute("aria-pressed", "false");
    await button("Task list").click();
    const task = input.getByRole("checkbox");
    await expect(task).toBeVisible();
    await expect(source).toHaveText("- [ ] Title");
    await task.click();
    await expect(task).toBeChecked();
    await button("Undo").click();
    await expect(task).not.toBeChecked();
    await button("Redo").click();
    await expect(source).toHaveText("- [x] Title");
    const resetToParagraph = async () => {
      await demo
        .getByRole("button", { name: "Reset document", exact: true })
        .click();
      await expect(
        input.getByRole("heading", { name: "A short note" }),
      ).toBeVisible();
      await input.fill("Example");
      await button("Paragraph").click();
    };
    await resetToParagraph();
    await button("Quote").click();
    await expect(source).toHaveText("> Example");
    await resetToParagraph();
    await button("Code block").click();
    await expect(source).toHaveText("```\nExample\n```");
    await resetToParagraph();
    await input.press("End");
    await button("Divider").click();
    await expect(source).toHaveText("Example\n\n---");

    await input.fill("");
    await button("Heading 1").click();
    const heading = input.getByRole("heading", { level: 1 });
    await expect
      .poll(() =>
        heading.evaluate(
          (element) => getComputedStyle(element, "::before").content,
        ),
      )
      .toContain('"Heading 1"');
    await expect
      .poll(() =>
        input.evaluate(
          (element) => getComputedStyle(element, "::before").display,
        ),
      )
      .toBe("none");
    await expect(source).toHaveText("");
    await expect(button("Heading 1")).toHaveAttribute("aria-pressed", "true");
    await input.press("Space");
    await expect(heading).not.toHaveAttribute("data-heading-placeholder");
    await expect(source).toHaveText("");
    await input.press("Backspace");
    await expect(heading).toHaveAttribute(
      "data-heading-placeholder",
      "Heading 1",
    );
    await page.keyboard.type("A title");
    await expect(heading).toHaveText("A title");
    await expect(heading).not.toHaveAttribute("data-heading-placeholder");
    await expect(source).toHaveText("# A title");
    await expect(
      demo
        .getByRole("region", { name: "Rendered Markdown" })
        .getByRole("heading", { level: 1, name: /A title/ }),
    ).toBeVisible();
    await input.fill("Description");
    await button("Heading 2").click();
    await expect(
      demo
        .getByRole("region", { name: "Rendered Markdown" })
        .getByRole("heading", { name: "Description", exact: true }),
    ).toBeVisible();
    await expect(page.locator("[id=description]")).toHaveCount(1);
  });

  test(`${platform} continues typing below a toolbar divider`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    await input.fill("Example");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.press("End");
    await demo.getByRole("button", { name: "Divider", exact: true }).click();
    const divider = input.getByRole("separator");
    await expect(divider).toHaveAttribute("contenteditable", "false");
    await page.keyboard.insertText("After the divider");
    await expect(source).toHaveText("Example\n\n---\n\nAfter the divider");
    const after = input.getByText("After the divider", { exact: true });
    await expect(after).toHaveJSProperty("tagName", "P");
    const [ruleBounds, paragraphBounds] = await Promise.all([
      divider.boundingBox(),
      after.boundingBox(),
    ]);
    expect(paragraphBounds?.y).toBeGreaterThan(
      ruleBounds ? ruleBounds.y + ruleBounds.height : Infinity,
    );
  });

  test(`${platform} converts divider and list shortcuts as soon as the marker is complete`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const paragraph = demo.getByRole("button", {
      name: "Paragraph",
      exact: true,
    });
    await input.fill("Example");
    await paragraph.click();
    await input.press("End");
    await page.keyboard.type(" ---");
    await expect(input.getByRole("separator")).toHaveCount(0);
    await input.press("Enter");
    await page.keyboard.type("---");
    await expect(input.getByRole("separator")).toBeVisible();
    await page.keyboard.insertText("Below");
    await expect(source).toHaveText("Example ---\n\n---\n\nBelow");

    for (const typeMarker of [
      async () => {
        await page.keyboard.type("-");
        await expect(input.getByText("-", { exact: true })).toBeVisible();
        await expect(input.getByRole("listitem")).toHaveCount(0);
        await page.keyboard.press("Space");
      },
      () => page.keyboard.insertText("- "),
    ]) {
      await demo
        .getByRole("button", { name: "Reset document", exact: true })
        .click();
      await expect(
        input.getByRole("heading", { name: "A short note" }),
      ).toBeVisible();
      await input.press("ControlOrMeta+a");
      await page.keyboard.insertText("List heading");
      await paragraph.click();
      await input.press("End");
      await input.press("Enter");
      await typeMarker();
      await expect(input.getByRole("listitem")).toHaveCount(1);
      await page.keyboard.insertText("List item");
      await expect(source).toHaveText("List heading\n\n- List item");
    }
  });

  test(`${platform} turns a populated paragraph into a list without changing its formatting`, async ({
    page,
  }) => {
    const { demo, input } = await openDemo(page, platform);
    await input
      .getByText("Select a few words and make them", { exact: false })
      .click();
    await input.press("Home");
    await page.keyboard.type("- ");
    const item = input
      .getByRole("listitem")
      .filter({ hasText: "Select a few words" });
    await expect(item.locator("strong")).toHaveText("bold");
    await expect(item.locator("em")).toHaveText("italic");
    await page.keyboard.type("Start: ");
    await expect(demo.locator("figure pre")).toContainText(
      "- Start: Select a few words and make them **bold** or *italic*.",
    );
  });

  test(`${platform} converts an existing bullet to a task and continues the list`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    await input.fill("Title");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await demo
      .getByRole("button", { name: "Bulleted list", exact: true })
      .click();
    await expect(source).toHaveText("- Title");
    await demo.getByRole("button", { name: "Task list", exact: true }).click();
    await expect(source).toHaveText("- [ ] Title");
    await input.getByRole("listitem").evaluate((item) => {
      const text = document
        .createTreeWalker(item, NodeFilter.SHOW_TEXT)
        .nextNode();
      if (text instanceof Text) getSelection()?.collapse(text, text.length);
    });
    await input.press("Enter");
    await page.keyboard.insertText("Another");
    await expect(source).toHaveText("- [ ] Title\n- [ ] Another");
    await expect(input.getByRole("checkbox")).toHaveCount(2);
  });

  test(`${platform} merges a paragraph into the preceding heading without losing inline formatting`, async ({
    page,
  }) => {
    const { input, source } = await openDemo(page, platform);
    const original = await source.textContent();
    await input.focus();
    await input
      .getByText("Select a few words", { exact: false })
      .evaluate((paragraph) => {
        getSelection()?.collapse(paragraph, 0);
      });
    await page.keyboard.press("Backspace");
    const heading = input.getByRole("heading", { level: 2 });
    await expect(heading).toHaveText(
      "A short noteSelect a few words and make them bold or italic.",
    );
    await expect(source).toHaveText(
      "## A short noteSelect a few words and make them **bold** or *italic*.\n\n- Write in the editor\n- Copy the Markdown below",
    );
    expect(
      await heading.evaluate((block) => {
        const selection = getSelection();
        if (!selection?.anchorNode || !block.contains(selection.anchorNode))
          return null;
        const leading = document.createRange();
        leading.setStart(block, 0);
        leading.setEnd(selection.anchorNode, selection.anchorOffset);
        return leading.toString();
      }),
    ).toBe("A short note");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(source).toHaveText(original ?? "");
  });

  test(`${platform} converts all three unchecked task shortcuts`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    await input.fill("Tasks");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.press("End");
    await input.press("Enter");
    for (const [index, marker] of ["- [ ] ", "- [] ", "[] "].entries()) {
      await page.keyboard.type(marker);
      await expect(input.getByRole("checkbox")).toHaveCount(index + 1);
      const label = `Task ${index + 1}`;
      await page.keyboard.type(label);
      await expect(input.getByRole("listitem").last()).toHaveJSProperty(
        "textContent",
        label,
      );
      await expect(source).toContainText(`- [ ] ${label}`);
      await input.press("Enter");
      await input.press("Enter");
    }
  });

  test(`${platform} removes the list marker with Backspace at the start of an item`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const target = input
      .getByRole("listitem")
      .filter({ hasText: "Write in the editor" });
    const atStart = () =>
      target.evaluate((item) => {
        const text = document
          .createTreeWalker(item, NodeFilter.SHOW_TEXT)
          .nextNode();
        if (text) getSelection()?.collapse(text, 0);
      });
    await input.focus();
    await atStart();
    await page.keyboard.press("Backspace");
    await expect(input.getByRole("listitem")).toHaveText([
      "Copy the Markdown below",
    ]);
    await expect(source).toContainText(
      "\n\nWrite in the editor\n\n- Copy the Markdown below",
    );
    await page.keyboard.press("ControlOrMeta+z");
    await expect(target).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(source).toContainText(
      "\n\nWrite in the editor\n\n- Copy the Markdown below",
    );
    await page.keyboard.press("ControlOrMeta+z");
    await expect(target).toBeVisible();

    await atStart();
    await demo.getByRole("button", { name: "Task list", exact: true }).click();
    await target.getByRole("checkbox").click();
    await expect(source).toContainText("- [x] Write in the editor");
    await input.focus();
    await atStart();
    await page.keyboard.press("Backspace");
    await expect(input.getByRole("checkbox")).toHaveCount(0);
    await expect(input.getByRole("listitem")).toHaveText([
      "Copy the Markdown below",
    ]);
    await page.keyboard.insertText("Start: ");
    await expect(source).toContainText(
      "\n\nStart: Write in the editor\n\n- Copy the Markdown below",
    );
  });

  test(`${platform} skips todo checkboxes when moving the caret left`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const items = input.getByRole("listitem");
    const paragraph = demo.getByRole("button", {
      name: "Paragraph",
      exact: true,
    });
    const startOfTask = (index: number) =>
      items.nth(index).evaluate((item) => {
        const text = document
          .createTreeWalker(item, NodeFilter.SHOW_TEXT)
          .nextNode();
        if (text) getSelection()?.collapse(text, 0);
      });

    await input.fill("Notes");
    await paragraph.click();
    await input.press("End");
    await input.press("Enter");
    await page.keyboard.type("- [ ] First");
    await input.press("Enter");
    await page.keyboard.type("Second");
    await expect(source).toHaveText("Notes\n\n- [ ] First\n- [ ] Second");

    await startOfTask(1);
    await input.press("ArrowLeft");
    await page.keyboard.insertText("!");
    await expect(source).toHaveText("Notes\n\n- [ ] First!\n- [ ] Second");

    await startOfTask(0);
    await input.press("ArrowLeft");
    await page.keyboard.insertText("!");
    await expect(source).toHaveText("Notes!\n\n- [ ] First!\n- [ ] Second");
    await input.press("ArrowRight");
    await page.keyboard.insertText("New ");
    await expect(source).toHaveText("Notes!\n\n- [ ] New First!\n- [ ] Second");

    await input.fill("");
    await paragraph.click();
    await page.keyboard.type("- [ ] ");
    await input.press("ArrowLeft");
    await page.keyboard.insertText("First");
    await expect(source).toHaveText("- [ ] First");
    await expect(items.getByRole("checkbox")).not.toBeChecked();
  });

  test(`${platform} splits a checked task at the caret and keeps the next task unchecked`, async ({
    browserName,
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const initial = await source.textContent();
    await input.fill("Tasks");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.press("End");
    await input.press("Enter");
    await page.keyboard.type("- [x] leftright");
    for (let index = 0; index < "right".length; index++)
      await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await expect(source).toHaveText("Tasks\n\n- [x] left\n- [ ] right");
    await page.keyboard.press("ControlOrMeta+z");
    // WebKit groups the initial typing and the split in one native undo step.
    await expect(source).toHaveText(
      browserName === "webkit" ? (initial ?? "") : "Tasks\n\n- [x] leftright",
    );
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(source).toHaveText("Tasks\n\n- [x] left\n- [ ] right");
    const right = input.getByRole("listitem").filter({ hasText: "right" });
    await right.click({ position: { x: 1, y: 10 } });
    await page.keyboard.press("Enter");
    await page.keyboard.type("Start ");
    await expect(source).toHaveText(
      "Tasks\n\n- [x] left\n- [ ] &nbsp;\n- [ ] Start right",
    );
    for (let index = 0; index < "right".length; index++)
      await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Next");
    await expect(source).toHaveText(
      "Tasks\n\n- [x] left\n- [ ] &nbsp;\n- [ ] Start right\n- [ ] Next",
    );
  });

  test(`${platform} continues a task immediately before an existing bullet list`, async ({
    page,
  }) => {
    const { input, source } = await openDemo(page, platform);
    await input
      .getByText("Select a few words", { exact: false })
      .evaluate((paragraph) => {
        paragraph.closest<HTMLElement>("[contenteditable]")?.focus();
        getSelection()?.collapse(paragraph, paragraph.childNodes.length);
      });
    await page.keyboard.press("Enter");
    await page.keyboard.type("- [] adsfad");
    await page.keyboard.press("Enter");
    await expect(source).toHaveText(
      "## A short note\n\nSelect a few words and make them **bold** or *italic*.\n\n- [ ] adsfad\n- [ ] &nbsp;\n\n- Write in the editor\n- Copy the Markdown below",
    );
    await page.keyboard.type("Next task");
    await expect(source).toContainText(
      "- [ ] adsfad\n- [ ] Next task\n\n- Write in the editor\n- Copy the Markdown below",
    );
    await page.keyboard.press("Enter");
    await expect(input.getByRole("checkbox")).toHaveCount(3);
    await page.keyboard.press("Backspace");
    await expect(input.getByRole("checkbox")).toHaveCount(2);
    await page.keyboard.type("Between the lists");
    await expect(source).toContainText(
      "- [ ] adsfad\n- [ ] Next task\n\nBetween the lists\n\n- Write in the editor\n- Copy the Markdown below",
    );
  });

  test(`${platform} edits Markdown in place and accepts external values`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const original = await source.textContent();
    await expect(
      input.getByRole("heading", { name: "A short note" }),
    ).toBeVisible();

    await input.fill("Hello world");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await expect(source).toHaveText("Hello world");
    await layoutButton(demo, "Compact").click();
    await input.press("End");
    for (let index = 0; index < 5; index++)
      await input.press("Shift+ArrowLeft");
    const selection = demo.getByRole("group", {
      name: "Selection formatting",
      exact: true,
    });
    await expect(selection).toBeVisible();
    const bold = selection.getByRole("button", { name: "Bold", exact: true });
    await bold.evaluate((button) => {
      const { top, left, width, height } = button.getBoundingClientRect();
      const overlay = document.createElement("div");
      overlay.id = "markdown-preview-obstruction";
      Object.assign(overlay.style, {
        position: "fixed",
        zIndex: "9999",
        top: `${top}px`,
        left: `${left}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      document.body.append(overlay);
    });
    try {
      await bold.click();
    } finally {
      await page
        .locator("#markdown-preview-obstruction")
        .evaluate((overlay) => overlay.remove());
    }
    await expect(input).toBeFocused();
    await expect(input.locator("b, strong")).toHaveText("world");
    await expect(source).toHaveText("Hello **world**");

    await input.press("ControlOrMeta+z");
    await expect(source).toHaveText("Hello world");
    await input.press("ControlOrMeta+Shift+z");
    await expect(source).toHaveText("Hello **world**");

    await input.press("ControlOrMeta+a");
    await pasteMarkdown(input, "Example *literal*", "<strong>Example</strong>");
    await expect(input).toHaveText("Example literal");
    await expect(input.locator("b, strong")).toHaveCount(0);
    await expect(source).toHaveText("Example *literal*");
    await page.keyboard.type("123");
    await expect(input).toHaveText("Example literal123");

    await input.fill("command");
    await input.press("End");
    await input.press("Shift+Home");
    await selection
      .getByRole("button", { name: "Inline code", exact: true })
      .click();
    await expect(input.locator("code")).toHaveText("command");
    await expect(source).toHaveText("`command`");
    await layoutButton(demo, "Standard").click();
    await demo
      .getByRole("button", { name: "Bulleted list", exact: true })
      .click();
    await expect(input.getByRole("listitem")).toHaveText("command");
    await expect(source).toHaveText("- `command`");

    await demo
      .getByRole("button", { name: "Reset document", exact: true })
      .click();
    await expect(
      input.getByRole("heading", { name: "A short note" }),
    ).toBeVisible();
    await expect(source).toHaveText(original ?? "");

    await input.fill("Notes - plain text");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.press("End");
    await input.press("Enter");
    await page.keyboard.type("- ");
    await expect(input.getByRole("listitem")).toHaveCount(1);
    await input.press("ControlOrMeta+z");
    await expect(input.getByRole("listitem")).toHaveCount(0);
    await expect(input).toContainText("-");
    await input.press("ControlOrMeta+Shift+z");
    await page.keyboard.type("First item");
    await expect(input.getByRole("listitem")).toHaveText("First item");
    await expect(source).toHaveText("Notes - plain text\n\n- First item");

    await input.press("Enter");
    await input.press("Enter");
    await page.keyboard.type("## Section");
    await expect(
      input.getByRole("heading", { level: 2, name: "Section" }),
    ).toBeVisible();
    await expect(source).toHaveText(
      "Notes - plain text\n\n- First item\n\n## Section",
    );

    await input.press("Enter");
    await page.keyboard.type("1. Step one");
    await expect(input.locator("ol").getByRole("listitem")).toHaveText(
      "Step one",
    );
    await expect(source).toHaveText(
      "Notes - plain text\n\n- First item\n\n## Section\n\n1. Step one",
    );

    await input.press("Enter");
    await expect(input.locator("ol").getByRole("listitem")).toHaveCount(2);
    await input.press("Backspace");
    await expect(input.locator("ol").getByRole("listitem")).toHaveCount(1);
    await page.keyboard.type("Still on this line");
    await expect(input.locator("ol").getByRole("listitem")).toHaveText(
      "Step one",
    );
    await expect(source).toHaveText(
      "Notes - plain text\n\n- First item\n\n## Section\n\n1. Step one\n\nStill on this line",
    );

    await input.press("Enter");
    await page.keyboard.type("- ");
    await expect(input.locator("ul").getByRole("listitem")).toHaveCount(2);
    await input.press("Backspace");
    await page.keyboard.type("New paragraph");
    await expect(input.locator("ul").getByRole("listitem")).toHaveCount(1);
    await expect(source).toHaveText(
      "Notes - plain text\n\n- First item\n\n## Section\n\n1. Step one\n\nStill on this line\n\nNew paragraph",
    );
  });

  test(`${platform} copies and pastes formatted lists and tasks`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const markdown =
      "## Plan\n\n3. First\n4. Second\n\n- [x] Done\n- [ ] **Next**";
    const original = await source.textContent();
    await input.press("ControlOrMeta+a");
    await pasteMarkdown(input, markdown);
    await expect(input.getByRole("heading", { name: "Plan" })).toBeVisible();
    await expect(input.getByRole("listitem")).toHaveCount(4);
    await expect(input.getByRole("checkbox").first()).toBeChecked();
    await expect(input.getByRole("checkbox").last()).not.toBeChecked();
    await expect(source).toHaveText(markdown);

    const tasks = input.getByRole("listitem");
    await tasks.nth(2).evaluate((first) => {
      const last = first.nextElementSibling;
      if (!last) throw new Error("Missing second task");
      const selection = getSelection();
      selection?.setBaseAndExtent(first, 1, last, last.childNodes.length);
    });
    const { text: copied } = await sendClipboardEvent(input, "copy");
    expect(copied).toBe("- [x] Done\n- [ ] **Next**");
    await input.press("ControlOrMeta+a");
    await pasteMarkdown(input, copied);
    await expect(source).toHaveText(copied);
    await expect(input.getByRole("checkbox").first()).toBeChecked();

    await demo
      .getByRole("button", { name: "Reset document", exact: true })
      .click();
    await expect(
      input.getByRole("heading", { name: "A short note" }),
    ).toBeVisible();
    await input.press("ControlOrMeta+a");
    await pasteMarkdown(
      input,
      "Packed\nShip",
      '<ul><li><input type="checkbox" checked>Packed</li><li><input type="checkbox">Ship</li></ul>',
    );
    await expect(source).toHaveText("- [x] Packed\n- [ ] Ship");
    await expect(input.getByRole("checkbox").last()).not.toBeChecked();
    await input.press("ControlOrMeta+z");
    await expect(source).toHaveText(original ?? "");
    await input.press("ControlOrMeta+Shift+z");
    await expect(source).toHaveText("- [x] Packed\n- [ ] Ship");

    await input.press("ControlOrMeta+a");
    await pasteMarkdown(input, "3. First\n4. Second");
    const second = input.getByText("Second", { exact: true });
    await second.evaluate((item) =>
      getSelection()?.collapse(item.firstChild, 3),
    );
    await pasteMarkdown(input, "- Inserted");
    await expect(source).toHaveText("3. First\n4. Sec\n\n- Inserted\n\n4. ond");
  });

  test(`${platform} nests list items with keyboard and toolbar actions`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const toolbar = demo.getByRole("group", { name: "Text formatting" });
    const indent = toolbar.getByRole("button", { name: "Indent list item" });
    const outdent = toolbar.getByRole("button", { name: "Outdent list item" });
    const caret = (label: string, offset: number) =>
      input.getByText(label, { exact: true }).evaluate((element, offset) => {
        const text = document
          .createTreeWalker(element, NodeFilter.SHOW_TEXT)
          .nextNode();
        if (text) getSelection()?.collapse(text, offset);
      }, offset);

    await input.focus();
    await caret("Write in the editor", 0);
    await expect(indent).toBeDisabled();
    await expect(outdent).toBeDisabled();
    await input.press("Tab");
    await expect(input).not.toBeFocused();
    await input.focus();
    await caret("Copy the Markdown below", 4);
    await expect(indent).toBeEnabled();
    const editorHeight = () =>
      input.evaluate((editor) => editor.getBoundingClientRect().height);
    const heightBeforeIndent = await editorHeight();
    await input.press("Tab");
    await expect(source).toContainText(
      "- Write in the editor\n\n  - Copy the Markdown below",
    );
    await expect(outdent).toBeEnabled();
    await expect.poll(editorHeight).toBeCloseTo(heightBeforeIndent, 0);
    await page.keyboard.insertText("!");
    await expect(source).toContainText("  - Copy! the Markdown below");
    await input.press("Shift+Tab");
    await expect(source).toContainText(
      "- Write in the editor\n- Copy! the Markdown below",
    );
    await expect(outdent).toBeDisabled();

    await input.press("ControlOrMeta+a");
    await pasteMarkdown(input, "- [ ] Parent\n- [x] **Done**\n- [ ] Next");
    await expect(input.getByRole("checkbox")).toHaveCount(3);
    await caret("Done", 2);
    await indent.click();
    await expect(source).toHaveText(
      "- [ ] Parent\n\n  - [x] **Done**\n- [ ] Next",
    );
    await expect(input.getByRole("checkbox").nth(1)).toBeChecked();
    await outdent.click();
    await expect(source).toHaveText("- [ ] Parent\n- [x] **Done**\n- [ ] Next");

    await input.press("ControlOrMeta+a");
    await pasteMarkdown(input, "3. First\n4. Second\n5. Third");
    await expect(source).toHaveText("3. First\n4. Second\n5. Third");
    await input.getByText("Second", { exact: true }).evaluate((second) => {
      const third = second.nextElementSibling;
      if (third)
        getSelection()?.setBaseAndExtent(
          second,
          0,
          third,
          third.childNodes.length,
        );
    });
    await indent.click();
    await expect(source).toHaveText("3. First\n\n   1. Second\n   2. Third");
    await caret("Second", 3);
    await input.press("Shift+Tab");
    await expect(source).toHaveText("3. First\n4. Second\n\n   2. Third");
    await caret("Third", 3);
    await outdent.click();
    await expect(source).toHaveText("3. First\n4. Second\n5. Third");
  });

  test.describe(`${platform} clipboard and code regressions`, () => {
    const commitPaste = async (
      demo: Locator,
      source: Locator,
      value: string,
    ) => {
      await expect.poll(() => source.textContent()).toBe(value);
      // End the paste's native undo group before testing the next edit.
      await demo.getByRole("button", { name: "Undo", exact: true }).click();
      await expect.poll(() => source.textContent()).not.toBe(value);
      await demo.getByRole("button", { name: "Redo", exact: true }).click();
      await expect.poll(() => source.textContent()).toBe(value);
    };

    test("indents selected bullet and task rows at the start of an adjacent list", async ({
      page,
    }) => {
      const { input, source } = await openDemo(page, platform);
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(
        input,
        "- Before\n- [x] Previous\n\n* First\n* [ ] Second\n\n+ Third",
      );
      const lists = input.locator(":scope > ul");
      await expect(lists).toHaveCount(3);
      await input.evaluate((editor) => {
        const lists = editor.querySelectorAll(":scope > ul");
        const first = lists[1]?.firstElementChild?.firstChild;
        const last = lists[2]?.lastElementChild?.lastChild;
        if (!(first instanceof Text) || !(last instanceof Text))
          throw new Error("Missing list labels");
        getSelection()?.setBaseAndExtent(last, last.length, first, 0);
      });
      await page.keyboard.press("Tab");
      await expect(input).toBeFocused();
      await expect(lists).toHaveCount(1);
      await expect(lists.locator("li > ul > li")).toHaveCount(3);
      await expect(source).toHaveText(
        "- Before\n- [x] Previous\n\n  - First\n  - [ ] Second\n  - Third",
      );
      await page.keyboard.press("Shift+Tab");
      await expect(source).toHaveText(
        "- Before\n- [x] Previous\n- First\n- [ ] Second\n- Third",
      );

      await input.getByRole("checkbox").last().focus();
      await page.keyboard.press("Tab");
      await expect(input).toBeFocused();
      await expect(source).toContainText("- First\n\n  - [ ] Second\n- Third");
    });

    test("turns a single bullet, todo, or numbered item into a standalone heading", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const heading = demo.getByRole("button", {
        name: "Heading 3",
        exact: true,
      });
      for (const [original, label, updated] of [
        [
          "- First\n- Bullet\n- Last",
          "Bullet",
          "- First\n\n### Bullet\n\n- Last",
        ],
        [
          "- First\n- [x] **Task**\n- Last",
          "Task",
          "- First\n\n### **Task**\n\n- Last",
        ],
        [
          "- [x] Parent\n\n  - One\n  - Child\n  - Three\n- Last",
          "Child",
          "- [x] Parent\n\n  - One\n\n### Child\n\n- Three\n\n- Last",
        ],
        [
          "4. First\n5. Numbered\n6. Last",
          "Numbered",
          "4. First\n\n### Numbered\n\n6. Last",
        ],
      ]) {
        await input.press("ControlOrMeta+a");
        await pasteMarkdown(input, original);
        await commitPaste(demo, source, original);
        await input.press("ControlOrMeta+a");
        await expect(heading).toBeDisabled();
        await input.getByText(label, { exact: true }).click();
        await heading.click();
        const converted = input.getByRole("heading", { name: label, level: 3 });
        await expect(converted).toBeVisible();
        await expect(
          input.getByRole("listitem").filter({ hasText: label }),
        ).toHaveCount(0);
        await expect(input.getByRole("checkbox")).toHaveCount(
          label === "Child" ? 1 : 0,
        );
        await expect(source).toHaveText(updated);
        await demo.getByRole("button", { name: "Undo", exact: true }).click();
        await expect(source).toHaveText(original);
        if (label === "Task")
          await expect(input.getByRole("checkbox")).toBeChecked();
        await demo.getByRole("button", { name: "Redo", exact: true }).click();
        await expect(source).toHaveText(updated);
      }

      await input.getByText("Last", { exact: true }).click();
      await demo
        .getByRole("button", { name: "Paragraph", exact: true })
        .click();
      await expect(source).toHaveText("4. First\n\n### Numbered\n\nLast");
    });

    test("turns a bullet or todo into a standalone quote without changing neighboring rows", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const quote = demo.getByRole("button", { name: "Quote", exact: true });
      for (const [row, label, quoted, checked] of [
        ["- **Bullet**", "Bullet", "**Bullet**", false],
        ["- [x] **Task**", "Task", "**Task**", true],
      ] as const) {
        const original = `- Before\n${row}\n- [x] Keep`;
        await input.press("ControlOrMeta+a");
        await pasteMarkdown(input, original);
        await commitPaste(demo, source, original);
        await input.getByText(label, { exact: true }).click();
        await quote.click();
        await expect(
          input.locator(":scope > blockquote").locator("strong"),
        ).toHaveText(label);
        await expect(input.getByRole("listitem")).toHaveText([
          "Before",
          "Keep",
        ]);
        await expect(input.getByRole("checkbox")).toBeChecked();
        await expect(source).toHaveText(
          `- Before\n\n> ${quoted}\n\n- [x] Keep`,
        );
        await demo.getByRole("button", { name: "Undo", exact: true }).click();
        await expect(source).toHaveText(original);
        await expect(input.getByRole("checkbox")).toHaveCount(checked ? 2 : 1);
        await expect(input.getByRole("checkbox").first()).toBeChecked();
      }
    });

    test("converts task rows to plain bullets or numbers without changing their neighbors", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      for (const [format, original, converted] of [
        [
          "Bulleted list",
          "- Before\n- [x] **Task**\n- [x] Keep",
          "- Before\n- **Task**\n- [x] Keep",
        ],
        [
          "Numbered list",
          "- Before\n- [x] **Task**\n- [x] Keep",
          "- Before\n\n1. **Task**\n\n- [x] Keep",
        ],
        [
          "Numbered list",
          "3. Before\n4. [x] **Task**\n5. [x] Keep",
          "3. Before\n4. **Task**\n5. [x] Keep",
        ],
        [
          "Bulleted list",
          "3. Before\n4. [x] **Task**\n5. [x] Keep",
          "3. Before\n\n- **Task**\n\n5. [x] Keep",
        ],
        [
          "Numbered list",
          "> - Before\n> - [x] **Task**\n> - [x] Keep",
          "> - Before\n>\n> 1. **Task**\n>\n> - [x] Keep",
        ],
      ]) {
        await input.press("ControlOrMeta+a");
        await pasteMarkdown(input, original);
        await commitPaste(demo, source, original);
        const task = input.getByRole("listitem").filter({ hasText: "Task" });
        const checkbox = task.getByRole("checkbox");
        await expect(checkbox).toBeChecked();
        await task.getByText("Task", { exact: true }).click();
        await demo.getByRole("button", { name: format, exact: true }).click();
        await expect(source).toHaveText(converted);
        await expect(task.locator("strong")).toHaveText("Task");
        await expect(checkbox).toHaveCount(0);
        await expect(input.getByRole("checkbox")).toBeChecked();
        await demo.getByRole("button", { name: "Undo", exact: true }).click();
        await expect(source).toHaveText(original);
        await expect(checkbox).toBeChecked();
        await demo.getByRole("button", { name: "Redo", exact: true }).click();
        await expect(source).toHaveText(converted);
      }
    });

    test("converts a selection spanning adjacent task lists into one numbered list", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(
        input,
        "- Before\n- [ ] First\n\n* [x] Second\n* [x] Keep",
      );
      await expect(input.locator(":scope > ul")).toHaveCount(2);
      await input
        .getByRole("listitem")
        .filter({ hasText: "First" })
        .evaluate((item) => {
          const first = item.lastChild;
          const second =
            item.parentElement?.nextElementSibling?.firstElementChild
              ?.lastChild;
          if (!(first instanceof Text) || !(second instanceof Text))
            throw new Error("Missing task labels");
          getSelection()?.setBaseAndExtent(second, second.length, first, 0);
        });
      await demo
        .getByRole("button", { name: "Numbered list", exact: true })
        .click();
      await expect(source).toHaveText(
        "- Before\n\n1. First\n2. Second\n\n- [x] Keep",
      );
      await expect(input.getByRole("checkbox")).toBeChecked();
      expect(await input.evaluate(() => getSelection()?.toString())).toMatch(
        /First\s+Second/,
      );
    });

    test("renders numbered tasks with their numbers and aligns unordered task labels", async ({
      page,
    }) => {
      const { demo, input } = await openDemo(page, platform);
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(
        input,
        "- Bullet\n- [x] Checked task\n\n  Task detail paragraph.\n\n3. Numbered row\n4. [ ] Numbered task",
      );
      const preview = demo.getByRole("region", { name: "Rendered Markdown" });
      const bullet = preview
        .getByRole("listitem")
        .filter({ hasText: "Bullet" });
      const task = preview
        .getByRole("listitem")
        .filter({ hasText: "Checked task" });
      const numberedTask = preview
        .getByRole("listitem")
        .filter({ hasText: "Numbered task" });
      await expect(task).toHaveCSS("list-style-type", "none");
      await expect(task.getByRole("checkbox")).toBeChecked();
      await expect(task.getByRole("checkbox")).toBeDisabled();
      await expect(numberedTask).toHaveCSS("list-style-type", "decimal");
      await expect(numberedTask.getByRole("checkbox")).not.toBeChecked();
      await expect(numberedTask.getByRole("checkbox")).toBeDisabled();
      const textLeft = (row: Locator) =>
        row.evaluate((element) => {
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          );
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect().left;
          }
          throw new Error("Missing list label");
        });
      expect(await textLeft(task)).toBeCloseTo(await textLeft(bullet), 0);
    });

    test("cuts Markdown tasks, leaves a blank document, and restores them on undo", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const tasks = "- [x] **Done**\n- [ ] Next";
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(input, tasks);
      await commitPaste(demo, source, tasks);
      await input.press("ControlOrMeta+a");
      expect(await sendClipboardEvent(input, "cut")).toEqual({
        text: tasks,
        markdown: tasks,
      });
      await expect(source).toHaveText("");
      await expect(input.getByRole("listitem")).toHaveCount(0);
      await demo.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(source).toHaveText(tasks);
      await expect(input.getByRole("checkbox").first()).toBeChecked();
      await demo.getByRole("button", { name: "Redo", exact: true }).click();
      await expect(source).toHaveText("");
      await page.keyboard.insertText("New paragraph");
      await expect(source).toHaveText("New paragraph");
    });

    test("starts a paragraph after a pasted divider", async ({ page }) => {
      const { input, source } = await openDemo(page, platform);
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(input, "# Before\n\n---");
      await expect(input.getByRole("separator")).toBeVisible();
      await page.keyboard.insertText("After");
      await expect(input.locator("p")).toHaveText("After");
      await expect(source).toHaveText("# Before\n\n---\n\nAfter");
    });

    test("pastes literally inside code and parses Markdown across block boundaries", async ({
      page,
    }) => {
      const { input, source } = await openDemo(page, platform);
      const value = "```ts\nabc\n```\n\nKeep this";
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(input, value);
      await expect(source).toHaveText(value);
      await input.locator("code").evaluate((code) => {
        getSelection()?.selectAllChildren(code);
      });
      await sendClipboardEvent(input, "paste", {
        "text/markdown": "**literal**",
      });
      await expect(input.locator("code")).toHaveText("**literal**");
      await input.locator("pre").evaluate((code) => {
        const start = code.querySelector("code")?.firstChild;
        const end = code.nextElementSibling?.firstChild;
        if (!start || !end) throw new Error("Missing paste selection");
        getSelection()?.setBaseAndExtent(start, 0, end, 4);
      });
      await pasteMarkdown(input, "## Replacement");
      await expect(
        input.getByRole("heading", { name: "Replacement" }),
      ).toBeVisible();
      await expect(source).toHaveText("## Replacement\n\nthis");
    });

    test("keeps inline Markdown and surviving prose outside the code fence", async ({
      page,
    }) => {
      const { input, source } = await openDemo(page, platform);
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(input, "```ts\nabc\n```\n\nKeep this");
      await expect(source).toHaveText("```ts\nabc\n```\n\nKeep this");
      await input.locator("pre").evaluate((block) => {
        const code = block.querySelector("code")?.firstChild;
        const prose = block.nextElementSibling?.firstChild;
        if (!code || !prose) throw new Error("Missing paste selection");
        getSelection()?.setBaseAndExtent(code, 1, prose, 4);
      });
      await pasteMarkdown(input, "**Replacement**");
      await expect(source).toHaveText(
        "```ts\na\n```\n\n**Replacement**\n\nthis",
      );
    });

    test("keeps adjacent code fences separate when changing a language", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      for (const original of [
        "```js\nabc\n```\n\n```js\ndef\n```",
        "> ```js\n> abc\n> ```\n>\n> ```js\n> def\n> ```",
      ]) {
        const updated = original.replace("```js", "```ts");
        await input.press("ControlOrMeta+a");
        await pasteMarkdown(input, original);
        await commitPaste(demo, source, original);
        const pickers = demo.getByRole("combobox", { name: "Code language" });
        await pickers.first().selectOption("ts");
        await expect(source).toHaveText(updated);
        await expect(input.locator("pre")).toHaveCount(2);
        await expect(input.locator("pre pre")).toHaveCount(0);
        await expect(pickers.last()).toHaveValue("js");
        await demo.getByRole("button", { name: "Undo", exact: true }).click();
        await expect(source).toHaveText(original);
        await demo.getByRole("button", { name: "Redo", exact: true }).click();
        await expect(source).toHaveText(updated);
      }
    });

    test("returns the caret to the same code offset after choosing a language", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      await input.press("ControlOrMeta+a");
      const original = "Before\n\n```js\nabc\n```\n\nAfter";
      await pasteMarkdown(input, original);
      await expect(source).toHaveText(original);
      await input.locator("code").evaluate((code) => {
        if (!code.firstChild) throw new Error("Missing code text");
        getSelection()?.collapse(code.firstChild, 1);
      });
      await page.keyboard.press("Tab");
      const picker = demo.getByRole("combobox", { name: "Code language" });
      await expect(picker).toBeFocused();
      await picker.selectOption("ts");
      await expect(source).toHaveText("Before\n\n```ts\nabc\n```\n\nAfter");
      await page.keyboard.press("Shift+Tab");
      await expect(input).toBeFocused();
      await page.keyboard.insertText("!");
      await expect(source).toHaveText("Before\n\n```ts\na!bc\n```\n\nAfter");
    });

    test("preserves code whitespace and undoes language changes separately", async ({
      page,
    }) => {
      const { demo, input, source } = await openDemo(page, platform);
      const code = 'const s = "a\u00a0b";';
      const fence = (language: string) => `\`\`\`${language}\n${code}\n\`\`\``;
      await input.press("ControlOrMeta+a");
      await pasteMarkdown(input, fence(""));
      await commitPaste(demo, source, fence(""));
      const picker = demo.getByRole("combobox", { name: "Code language" });
      await picker.focus();
      await picker.selectOption("ts");
      await expect(picker).toBeFocused();
      await expect.poll(() => source.textContent()).toBe(fence("ts"));
      await demo.getByRole("button", { name: "Undo", exact: true }).click();
      await expect(picker).toHaveValue("");
      await expect.poll(() => source.textContent()).toBe(fence(""));
      await demo.getByRole("button", { name: "Redo", exact: true }).click();
      await expect(picker).toHaveValue("ts");
      await expect.poll(() => source.textContent()).toBe(fence("ts"));
    });
  });

  test(`${platform} offers selection formatting and filtered slash actions`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const selection = demo.getByRole("group", {
      name: "Selection formatting",
      exact: true,
    });
    const actions = demo.getByRole("listbox", { name: "Insert content" });
    await input.fill("Reference");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input
      .getByText("Reference", { exact: true })
      .evaluate((paragraph) => {
        getSelection()?.selectAllChildren(paragraph);
      });
    await expect(selection).toHaveCount(0);
    await layoutButton(demo, "Compact").click();
    await expect(
      demo.getByRole("group", { name: "Text formatting" }),
    ).toHaveCount(0);
    await input.focus();
    await input
      .getByText("Reference", { exact: true })
      .evaluate((paragraph) => {
        getSelection()?.collapse(paragraph, paragraph.childNodes.length);
      });
    await expect(selection).toHaveCount(0);
    await input
      .getByText("Reference", { exact: true })
      .evaluate((paragraph) => {
        getSelection()?.selectAllChildren(paragraph);
      });
    const strike = selection.getByRole("button", {
      name: "Strikethrough",
      exact: true,
    });
    await strike.click();
    await expect(source).toHaveText("~~Reference~~");
    await expect(strike).toHaveAttribute("aria-pressed", "true");
    await strike.click();
    await expect(source).toHaveText("Reference");
    await selection.getByRole("button", { name: "Link", exact: true }).click();
    const linkUrl = demo.getByRole("textbox", { name: "Link URL" });
    const linkPopup = demo.locator("[data-markdown-link-form]");
    const reference = input.getByText("Reference", { exact: true });
    const expectLinkBelow = () =>
      expect
        .poll(async () => {
          const [text, popup] = await Promise.all([
            reference.boundingBox(),
            linkPopup.boundingBox(),
          ]);
          return !!(
            text &&
            popup &&
            popup.y >= text.y + text.height &&
            popup.y < text.y + text.height + 10
          );
        })
        .toBe(true);
    await expect(linkUrl).toBeFocused();
    await expectLinkBelow();
    await page.keyboard.type("https://example.com");
    await demo.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(
      input.getByRole("link", { name: "Reference" }),
    ).toHaveAttribute("href", "https://example.com");
    await expect(source).toHaveText("[Reference](https://example.com)");
    await input.locator("p").evaluate((paragraph) => {
      getSelection()?.collapse(paragraph, paragraph.childNodes.length);
    });
    await reference.click();
    await expect(linkUrl).toHaveValue("https://example.com");
    await expectLinkBelow();
    await expect(input).toBeFocused();
    await input.press("Escape");
    await expect(linkUrl).toHaveCount(0);

    await input.locator("p").evaluate((paragraph) => {
      getSelection()?.collapse(paragraph, paragraph.childNodes.length);
    });
    await reference.click();
    await linkUrl.fill("https://example.org");
    await linkUrl.press("Enter");
    await expect(
      input.getByRole("link", { name: "Reference" }),
    ).toHaveAttribute("href", "https://example.org");
    await expect(source).toHaveText("[Reference](https://example.org)");
    await input.locator("p").evaluate((paragraph) => {
      getSelection()?.collapse(paragraph, paragraph.childNodes.length);
    });
    await input.press("Enter");
    await page.keyboard.type("/");
    await expect(
      actions.getByRole("option", { name: "Paragraph", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await input.press("ArrowDown");
    await expect(
      actions.getByRole("option", { name: "Heading 1", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await input.press("Escape");
    await expect(actions).toHaveCount(0);
    await input.press("Backspace");
    await page.keyboard.type("/quote");
    await expect(actions.getByRole("option")).toHaveCount(1);
    await expect(
      actions.getByRole("option", { name: "Quote" }),
    ).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect(actions).toHaveCount(0);
    await page.keyboard.type("Quoted");
    await expect(input.locator("blockquote")).toHaveText("Quoted");
    await expect(source).toHaveText(
      "[Reference](https://example.org)\n\n> Quoted",
    );
  });

  test(`${platform} inserts tasks, dividers, and fenced code from the slash menu`, async ({
    page,
  }) => {
    const { demo, input, source } = await openDemo(page, platform);
    const actions = demo.getByRole("listbox", { name: "Insert content" });
    await input.fill("Plan");
    await demo.getByRole("button", { name: "Paragraph", exact: true }).click();
    await input.press("End");
    await input.press("Enter");
    await page.keyboard.type("/divider");
    await actions.getByRole("option", { name: "Divider", exact: true }).click();
    await expect(input.locator("hr")).toBeVisible();
    await page.keyboard.type("/task");
    await actions
      .getByRole("option", { name: "Task list", exact: true })
      .click();
    await page.keyboard.type("First task");
    const checkbox = input.getByRole("checkbox", { name: "Toggle task" });
    await expect(checkbox).toHaveCount(1);
    await input.press("Enter");
    await page.keyboard.type("Second task");
    await expect(checkbox).toHaveCount(2);
    await input.press("Enter");
    await input.press("Enter");
    await expect(checkbox).toHaveCount(2);
    await page.keyboard.type("/code block");
    await actions
      .getByRole("option", { name: "Code block", exact: true })
      .click();
    await page.keyboard.type("const one = 1;");
    await input.press("Enter");
    await page.keyboard.type("two");
    await expect(input.locator("pre")).toContainText("one");
    await checkbox.first().click();
    await expect(source).toHaveText(
      "Plan\n\n---\n\n- [x] First task\n- [ ] Second task\n\n```\nconst one = 1;\ntwo\n```",
    );
    const language = demo.getByRole("combobox", { name: "Code language" });
    await expect(language).toHaveValue("");
    await expect(language).toHaveJSProperty("tagName", "SELECT");
    const [picker, code] = await Promise.all([
      language.boundingBox(),
      input.locator("pre").boundingBox(),
    ]);
    expect(
      picker && code && picker.y >= code.y && picker.y < code.y + code.height,
    ).toBe(true);
    await language.selectOption("ts");
    await expect(source).toHaveText(
      "Plan\n\n---\n\n- [x] First task\n- [ ] Second task\n\n```ts\nconst one = 1;\ntwo\n```",
    );
    await expect
      .poll(() =>
        input.locator("pre").evaluate((block) => {
          const keywords = CSS.highlights.get("krakstack-markdown-keyword");
          return Array.from(keywords ?? []).some(
            (range) =>
              range instanceof Range &&
              block.contains(range.startContainer) &&
              range.toString() === "const",
          );
        }),
      )
      .toBe(true);
    await language.selectOption("python");
    await expect(source).toContainText("```python\nconst one = 1;\ntwo\n```");
    await language.selectOption({ label: "plaintext" });
    await expect(source).toContainText("```\nconst one = 1;\ntwo\n```");

    const selectionTools = demo.getByRole("group", {
      name: "Selection formatting",
    });
    await layoutButton(demo, "Compact").click();
    await input.focus();
    await input.getByText("Plan", { exact: true }).evaluate((paragraph) => {
      getSelection()?.selectAllChildren(paragraph);
    });
    await expect(selectionTools).toBeVisible();
    await input.locator("pre").evaluate((block) => {
      getSelection()?.selectAllChildren(block);
    });
    await expect(selectionTools).toBeHidden();

    await layoutButton(demo, "Standard").click();
    await input.getByText("Plan", { exact: true }).click();
    await demo.getByRole("button", { name: "Code block", exact: true }).click();
    await expect(language).toHaveCount(2);
    await language.first().selectOption("sql");
    await expect(source).toContainText("```sql\nPlan\n```");
    await expect(source).toContainText("```\nconst one = 1;\ntwo\n```");
  });
}
