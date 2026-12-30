// Generated from src/lib/oxlint/plugin.ts by bun run registry:generate.

// src/lib/oxlint/imports.ts
var importBinding = (scope, name) => {
  const binding = scope.set.get(name);
  if (!binding) return scope.upper ? importBinding(scope.upper, name) : void 0;
  return binding.defs[0]?.node;
};
var effectCall = (context, node) => {
  const { callee } = node;
  const member =
    callee.type === "MemberExpression" && !callee.computed ? callee : void 0;
  const target = member?.object ?? callee;
  if (target.type !== "Identifier") return;
  const specifier = importBinding(
    context.sourceCode.getScope(node),
    target.name,
  );
  if (specifier?.parent?.type !== "ImportDeclaration") return;
  const source = specifier.parent.source.value;
  const module = source.match(/^effect\/(\w+)$/)?.[1];
  if (specifier.type === "ImportNamespaceSpecifier" && module && member)
    return `${module}.${member.property.name}`;
  if (
    specifier.type !== "ImportSpecifier" ||
    specifier.imported.type !== "Identifier"
  )
    return;
  const imported = specifier.imported.name;
  if (source === "effect" && member)
    return `${imported}.${member.property.name}`;
  if (module && !member) return `${module}.${imported}`;
};
var importsValues = (node) =>
  node.importKind !== "type" &&
  node.specifiers.some(
    (specifier) =>
      specifier.type !== "ImportSpecifier" || specifier.importKind !== "type",
  );

// src/lib/oxlint/rules/no-manual-effect-runtime-in-tests.ts
var runtimeMethods = /* @__PURE__ */ new Set([
  "Effect.runPromise",
  "Effect.runSync",
  "Effect.runPromiseExit",
  "Effect.runSyncExit",
  "ManagedRuntime.make",
]);
var noManualEffectRuntimeInTests = {
  createOnce: (context) => ({
    before: () =>
      /runPromise|runSync|ManagedRuntime|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const method = effectCall(context, node);
      if (method && runtimeMethods.has(method)) {
        context.report({
          node,
          message:
            "Use it.effect from @effect/vitest and provide test layers with Effect.provide.",
        });
      }
    },
  }),
};

// src/lib/oxlint/rules/no-react-primitives-in-html.ts
var reactPrimitives = [
  /(?:^|\/)components\/ui(?:\/|$)/,
  /^@(?:base-ui\/react|shadcn\/react)(?:\/|$)/,
  /^@radix-ui\/react-/,
  /^@krak-stack\/registry\/.+\/react(?:\/|$)/,
];
var noReactPrimitivesInHtml = {
  createOnce: (context) => ({
    before: () =>
      /components\/ui|@base-ui|@shadcn|@radix-ui|@krak-stack|\\/.test(
        context.sourceCode.text,
      ),
    Program(program) {
      const imports = program.body.filter(
        (node) => node.type === "ImportDeclaration",
      );
      const htmlView =
        /(?:^|[/\\])(?:html|effect-ui)(?:[/\\]|\.tsx?$)/.test(
          context.filename.startsWith(context.cwd + "/")
            ? context.filename.slice(context.cwd.length + 1)
            : context.filename,
        ) ||
        imports.some((node) =>
          /^effect\/ui\/html(?:\/|$)/.test(node.source.value),
        );
      if (!htmlView) return;
      for (const node of imports) {
        if (
          importsValues(node) &&
          reactPrimitives.some((pattern) => pattern.test(node.source.value))
        ) {
          context.report({
            node: node.source,
            message:
              "Use EffectCN or a KrakStack /html primitive in Effect UI views.",
          });
        }
      }
    },
  }),
};

// src/lib/oxlint/rules/no-runtime-globals.ts
var reportRuntime = (context, node, name) =>
  context.report({
    node,
    message:
      name === "process"
        ? "Avoid global process. Use Effect Config or inject runtime capabilities."
        : "Avoid global Bun. Use Effect services and provide Bun layers at the entry point.",
  });
var checkRuntimeKey = (context, key, computed) => {
  const name =
    key.type === "Literal"
      ? key.value
      : !computed && key.type === "Identifier"
        ? key.name
        : void 0;
  if (name === "Bun" || name === "process") reportRuntime(context, key, name);
};
var noRuntimeGlobals = {
  createOnce: (context) => ({
    // Scope analysis is expensive. Include escaped identifiers in the fallback.
    before: () => /\b(?:process|Bun)\b|\\[ux]/.test(context.sourceCode.text),
    Program(program) {
      const scope = context.sourceCode.getScope(program);
      for (const name of ["process", "Bun", "globalThis", "global"]) {
        const references =
          scope.set.get(name)?.references ??
          scope.through.filter((ref) => ref.identifier.name === name);
        for (const { identifier } of references) {
          if (name === "Bun" || name === "process") {
            reportRuntime(context, identifier, name);
            continue;
          }
          let object = identifier;
          let parent = object.parent;
          while (
            parent.type === "TSAsExpression" ||
            parent.type === "TSSatisfiesExpression" ||
            parent.type === "TSNonNullExpression" ||
            parent.type === "TSTypeAssertion"
          ) {
            object = parent;
            parent = parent.parent;
          }
          if (parent.type === "MemberExpression" && parent.object === object) {
            checkRuntimeKey(context, parent.property, parent.computed);
          }
          const pattern =
            parent.type === "VariableDeclarator" && parent.init === object
              ? parent.id
              : parent.type === "AssignmentExpression" &&
                  parent.right === object
                ? parent.left
                : void 0;
          if (pattern?.type === "ObjectPattern") {
            for (const property of pattern.properties) {
              if (property.type === "Property")
                checkRuntimeKey(context, property.key, property.computed);
            }
          }
        }
      }
    },
  }),
};

// src/lib/oxlint/rules/no-runtime-imports.ts
import { isBuiltin } from "node:module";
var noRuntimeImports = {
  createOnce: (context) => {
    const check = (source) => {
      if (!source) return;
      const value =
        source.type === "Literal"
          ? source.value
          : source.type === "TemplateLiteral"
            ? source.quasis[0]?.value.cooked
            : null;
      if (typeof value !== "string") return;
      const dynamic =
        source.type === "TemplateLiteral" && source.expressions.length > 0;
      if (
        /^(?:node:|bun:)/.test(value) ||
        (!dynamic && (value === "bun" || isBuiltin(value)))
      ) {
        context.report({
          node: source,
          message:
            "Use Effect services such as FileSystem and Path. Isolate runtime imports in an adapter.",
        });
      }
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
      CallExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require" &&
          context.sourceCode.isGlobalReference(node.callee)
        )
          check(node.arguments[0]);
      },
    };
  },
};

// src/lib/oxlint/rules/prefer-effect-http.ts
var preferEffectHttp = {
  createOnce: (context) => ({
    before: () => /fetch|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const { callee } = node;
      if (
        callee.type === "Identifier" &&
        callee.name === "fetch" &&
        context.sourceCode.isGlobalReference(callee)
      ) {
        context.report({
          node,
          message:
            "Use HttpClient with FetchHttpClient at the runtime boundary.",
        });
      }
    },
  }),
};

// src/lib/oxlint/rules/prefer-effectcn.ts
var controls = /* @__PURE__ */ new Set([
  "Accordion",
  "AlertDialog",
  "Calendar",
  "Checkbox",
  "Combobox",
  "Dialog",
  "Drawer",
  "Field",
  "FileDrop",
  "Menu",
  "Menubar",
  "NavigationMenu",
  "Popover",
  "ScrollArea",
  "Select",
  "Tabs",
  "ToastProvider",
  "ToggleGroup",
  "Tooltip",
]);
var controlName = (specifier) => {
  if (
    specifier.type !== "ImportSpecifier" ||
    specifier.importKind === "type" ||
    specifier.imported.type !== "Identifier"
  )
    return;
  const name = specifier.imported.name;
  if (!controls.has(name)) return;
  return name
    .replace(/Provider$/, "")
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .toLowerCase();
};
var styledParts = /* @__PURE__ */ new Map([
  ["menu.list", "MenuList"],
  ["menu.trigger", "MenuTrigger"],
  ["menu.item", "MenuItem"],
  ["menu.radioItem", "MenuRadioItem"],
  ["menu.checkboxItem", "MenuCheckboxItem"],
  ["combobox.list", "ComboboxList"],
  ["combobox.input", "ComboboxInput"],
  ["combobox.inputGroup", "ComboboxInputGroup"],
  ["combobox.group", "ComboboxGroup"],
  ["combobox.groupLabel", "ComboboxGroupLabel"],
  ["combobox.item", "ComboboxItem"],
]);
var checkView = (context, call, control) => {
  if (control !== "menu" && control !== "combobox") return;
  const options = call.arguments[1];
  if (options?.type !== "ObjectExpression") return;
  for (const property of options.properties) {
    if (
      property.type !== "Property" ||
      property.computed ||
      property.key.type !== "Identifier" ||
      property.key.name !== "view"
    )
      continue;
    const view = property.value;
    if (
      view.type !== "ArrowFunctionExpression" &&
      view.type !== "FunctionExpression"
    )
      continue;
    const parts = view.params[0];
    if (parts?.type !== "Identifier") continue;
    const binding = context.sourceCode
      .getDeclaredVariables(view)
      .find((variable) => variable.name === parts.name);
    for (const { identifier } of binding?.references ?? []) {
      const member = identifier.parent;
      if (
        member.type !== "MemberExpression" ||
        member.object !== identifier ||
        member.computed ||
        member.parent.type !== "CallExpression" ||
        member.parent.callee !== member
      )
        continue;
      const component = styledParts.get(`${control}.${member.property.name}`);
      if (!component) continue;
      context.report({
        node: member,
        message: `Use EffectCN ${component} for this ${control} part.`,
      });
    }
  }
};
var preferEffectcn = {
  createOnce: (context) => ({
    before: () => /effect\/ui\/kit|\\/.test(context.sourceCode.text),
    Program(program) {
      const imports = program.body
        .filter((node) => node.type === "ImportDeclaration")
        .filter(importsValues);
      const parts = new Set(
        imports.map(
          (node) =>
            node.source.value.match(/(?:^|\/|@)effectcn\/([\w-]+)$/)?.[1],
        ),
      );
      for (const node of imports) {
        if (!/^effect\/ui\/kit(?:\/|$)/.test(node.source.value)) continue;
        for (const specifier of node.specifiers) {
          const control = controlName(specifier);
          if (!control) continue;
          const binding = context.sourceCode.getDeclaredVariables(specifier)[0];
          for (const { identifier } of binding?.references ?? []) {
            const call = identifier.parent;
            if (call.type !== "CallExpression" || call.callee !== identifier)
              continue;
            if (parts.has(control)) {
              checkView(context, call, control);
              continue;
            }
            context.report({
              node: specifier,
              message: `Check EffectCN for matching ${control} parts before styling the kit control directly.`,
            });
            break;
          }
        }
      }
    },
  }),
};

// src/lib/oxlint/rules/prefer-redacted-config.ts
var secret =
  /(?:^|[_.-])(?:password|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|secret[_-]?key)$/i;
var preferRedactedConfig = {
  createOnce: (context) => ({
    before: () => /Config|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const key = node.arguments[0];
      if (
        key?.type !== "Literal" ||
        typeof key.value !== "string" ||
        !secret.test(key.value)
      )
        return;
      const method = effectCall(context, node);
      if (method === "Config.String" || method === "Config.NonEmptyString") {
        context.report({
          node,
          message: `Use Config.Redacted("${key.value}") to keep secrets out of logs.`,
        });
      }
    },
  }),
};

// src/lib/oxlint/rules/prefer-schema-json.ts
var preferSchemaJson = {
  createOnce: (context) => ({
    before: () => /JSON|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const { callee } = node;
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.name === "parse" &&
        callee.object.type === "Identifier" &&
        callee.object.name === "JSON" &&
        context.sourceCode.isGlobalReference(callee.object)
      ) {
        context.report({
          node,
          message:
            "Decode JSON with Schema.fromJsonString or HttpClientResponse.schemaBodyJson.",
        });
      }
    },
  }),
};

// src/lib/oxlint/rules/require-suppression-reason.ts
var requireSuppressionReason = {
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

// src/lib/oxlint/plugin.ts
var plugin = {
  meta: { name: "krak-stack" },
  rules: {
    "no-manual-effect-runtime-in-tests": noManualEffectRuntimeInTests,
    "prefer-redacted-config": preferRedactedConfig,
    "require-suppression-reason": requireSuppressionReason,
    "no-runtime-globals": noRuntimeGlobals,
    "no-runtime-imports": noRuntimeImports,
    "prefer-effect-http": preferEffectHttp,
    "prefer-schema-json": preferSchemaJson,
    "no-react-primitives-in-html": noReactPrimitivesInHtml,
    "prefer-effectcn": preferEffectcn,
  },
};
var plugin_default = plugin;
export { plugin_default as default };
