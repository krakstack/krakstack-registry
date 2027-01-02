import type { Extensions } from "@tiptap/core";
import { TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";
import { Schema } from "effect";
import { ListConversionExtension, TaskItemExtension } from "./extensions/lists";
import {
  VariableExtension,
  type VariableOptions,
} from "./extensions/variables";
import { RichTextLink } from "./schema";

export const richTextExtensions = ({
  variables = [],
  taskLabel,
}: {
  variables?: VariableOptions["variables"];
  taskLabel?: () => string;
} = {}): Extensions => [
  StarterKit.configure({
    link: {
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      isAllowedUri: (url) => Schema.is(RichTextLink)(url),
    },
    undoRedo: { depth: 100 },
    heading: { levels: [1, 2, 3] },
  }),
  TaskList,
  TaskItemExtension.configure({
    nested: true,
    ...(taskLabel && { a11y: { checkboxLabel: taskLabel } }),
  }),
  ListConversionExtension,
  VariableExtension.configure({ variables }),
];
