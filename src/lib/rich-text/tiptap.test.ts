// @vitest-environment jsdom
import { describe, expect, it } from "@effect/vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import { Schema } from "effect";
import { richTextExtensions } from "./tiptap";
import { ValidationExtension } from "./extensions/validation";
import { RichTextDocument } from "./schema";
import { richTextFromString, richTextPlainText } from "./model";
import { VariableExtension } from "./extensions/variables";
import StarterKit from "@tiptap/starter-kit";

const typeText = ({ view }: Editor, text: string) => {
  for (const character of text) {
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    const handled = view.someProp("handleTextInput", (handler) =>
      handler(view, from, to, character, insert),
    );
    if (!handled) view.dispatch(insert());
  }
};

describe("native Tiptap documents", () => {
  it("configures variables directly alongside StarterKit", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        StarterKit,
        VariableExtension.configure({
          variables: [
            { key: "city", label: "City", type: "text", sample: "Paris" },
          ],
        }),
      ],
    });
    try {
      editor.commands.insertContent({ type: "mention", attrs: { id: "city" } });
      expect(editor.getText()).toBe("{{city}}");
      expect(editor.view.dom.textContent).toBe("{{City}}");
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ...["[] ", "[ ] "].map((marker) => ({
      first: "1. ",
      source: "orderedList",
      itemType: "listItem",
      marker,
      target: "taskList",
    })),
    {
      first: "1. ",
      source: "orderedList",
      itemType: "listItem",
      marker: "- ",
      target: "bulletList",
    },
    {
      first: "- ",
      source: "bulletList",
      itemType: "listItem",
      marker: "1. ",
      target: "orderedList",
    },
    {
      first: "- [] ",
      source: "taskList",
      itemType: "taskItem",
      marker: "- ",
      target: "bulletList",
    },
    {
      first: "- [] ",
      source: "taskList",
      itemType: "taskItem",
      marker: "1. ",
      target: "orderedList",
    },
  ])(
    "converts only the current $source item to $target with $marker",
    ({ first, source, itemType, marker, target }) => {
      const editor = new Editor({
        element: document.createElement("div"),
        extensions: richTextExtensions(),
      });
      try {
        typeText(editor, `${first}First`);
        expect(editor.commands.splitListItem(itemType)).toBe(true);
        const second = editor.state.selection.from;
        typeText(editor, "Second");
        expect(editor.commands.splitListItem(itemType)).toBe(true);
        typeText(editor, "Third");
        editor.commands.setTextSelection(second);
        typeText(editor, marker);
        typeText(editor, "Edited ");

        const blocks = editor.state.doc.children.filter(
          (node) => node.type.name !== "paragraph",
        );
        expect(blocks.map((node) => node.type.name)).toEqual([
          source,
          target,
          source,
        ]);
        expect(blocks.map((node) => node.textContent)).toEqual([
          "First",
          "Edited Second",
          "Third",
        ]);
        if (source === "orderedList") expect(blocks[2]?.attrs.start).toBe(3);
      } finally {
        editor.destroy();
      }
    },
  );

  it.each(["[]", "[ ]"])(
    "converts a bullet list when typing %s and a space",
    (marker) => {
      const editor = new Editor({
        element: document.createElement("div"),
        extensions: richTextExtensions(),
      });
      try {
        typeText(editor, "- First");
        expect(editor.commands.splitListItem("listItem")).toBe(true);
        typeText(editor, `${marker} Second`);

        const list = editor.state.doc.firstChild;
        expect(list?.type.name).toBe("taskList");
        expect(
          list?.children.map((item) => [item.textContent, item.attrs.checked]),
        ).toEqual([
          ["First", false],
          ["Second", false],
        ]);
      } finally {
        editor.destroy();
      }
    },
  );

  it("Backspace removes the empty task without undoing the list conversion", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: richTextExtensions(),
    });
    try {
      typeText(editor, "- First");
      expect(editor.commands.splitListItem("listItem")).toBe(true);
      typeText(editor, "[ ] ");

      const { view } = editor;
      const event = new KeyboardEvent("keydown", { key: "Backspace" });
      expect(
        view.someProp("handleKeyDown", (handle) => handle(view, event)),
      ).toBe(true);

      const list = editor.state.doc.firstChild;
      expect(list?.type.name).toBe("taskList");
      expect(list?.children.map((item) => item.textContent)).toEqual(["First"]);
      const { $from } = editor.state.selection;
      expect($from.parent.textContent).toBe("First");
      expect($from.parentOffset).toBe(5);
    } finally {
      editor.destroy();
    }
  });

  it("uses standard heading, nested-list and mark nodes without custom envelopes", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: richTextExtensions(),
      content: {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [
              { type: "text", text: "Hello", marks: [{ type: "bold" }] },
            ],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "One" }],
                  },
                  {
                    type: "orderedList",
                    content: [
                      {
                        type: "listItem",
                        content: [
                          {
                            type: "paragraph",
                            content: [{ type: "text", text: "Nested" }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    try {
      const value: JSONContent = editor.getJSON();
      expect(Schema.is(RichTextDocument)(value)).toBe(true);
      expect(value.type).toBe("doc");
      expect(value).not.toHaveProperty("version");
      expect(value).not.toHaveProperty("blocks");
      expect(value.content?.[1]?.type).toBe("bulletList");
      expect(value.content?.[1]?.content?.[0]?.content?.[1]?.type).toBe(
        "orderedList",
      );
      expect(richTextPlainText(value)).toContain("Nested");
    } finally {
      editor.destroy();
    }
  });

  it("round trips native mention variables and serialized token length limits", () => {
    let invalid = false;
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: [
        ...richTextExtensions(),
        ValidationExtension.configure({
          maxLength: () => 20,
          onInvalid: (value) => {
            invalid = value;
          },
        }),
      ],
      content: richTextFromString("Hi "),
    });
    try {
      editor.commands.setTextSelection(4);
      editor.commands.insertContent({
        type: "mention",
        attrs: { id: "firstName", label: "First name" },
      });
      const value = editor.getJSON();
      expect(value.content?.[0]?.content?.[1]?.type).toBe("mention");
      expect(richTextPlainText(value)).toBe("Hi {{firstName}}");
      expect(richTextPlainText(value, { firstName: "Alex" })).toBe("Hi Alex");
      editor.commands.insertContent("too much text");
      expect(invalid).toBe(true);
      expect(editor.getJSON()).toEqual(value);
    } finally {
      editor.destroy();
    }
  });

  it("validates the native JSON boundary and rejects legacy documents and unsafe links", () => {
    expect(Schema.is(RichTextDocument)({ version: 1, blocks: [] })).toBe(false);
    expect(Schema.is(RichTextDocument)({ type: "paragraph" })).toBe(false);
    expect(
      Schema.is(RichTextDocument)({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Click",
                marks: [
                  { type: "link", attrs: { href: "javascript:alert(1)" } },
                ],
              },
            ],
          },
        ],
      }),
    ).toBe(false);
    const native = richTextFromString("Hello\nWorld");
    expect(Schema.decodeSync(RichTextDocument)(native)).toStrictEqual(native);
  });
});
