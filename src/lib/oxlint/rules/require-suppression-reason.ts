import type { Rule } from "@oxlint/plugins";

export const requireSuppressionReason: Rule = {
  createOnce: (context) => ({
    before: () =>
      /(?:oxlint|eslint)-disable|@ts-/.test(context.sourceCode.text),
    Program() {
      let explainedThrough = -1;
      for (const comment of context.sourceCode.getAllComments()) {
        const text = comment.value.trim();
        const lint =
          /^(?:oxlint|eslint)-disable(?:-next-line|-line)?(?:\s|$)/.test(text);
        const ts = /^@ts-(?:ignore|expect-error|nocheck)\b/.exec(text);
        if (!lint && !ts) {
          if (text && !/^(?:oxlint|eslint)-enable/.test(text))
            explainedThrough = comment.loc.end.line + 1;
          continue;
        }
        const reason = ts
          ? text.slice(ts[0].length).replace(/^[\s:-]+/, "")
          : text.split(/\s+--\s+/)[1]?.trim();
        if (reason || explainedThrough === comment.loc.start.line) {
          explainedThrough = comment.loc.end.line + 1;
          continue;
        }
        context.report({
          node: comment,
          message: ts
            ? "Explain why this TypeScript suppression is needed."
            : "Explain this suppression with `-- reason` after the rule name.",
        });
      }
    },
  }),
};
