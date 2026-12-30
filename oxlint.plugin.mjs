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

// src/lib/oxlint/rules/effect-spans.ts
var unnamed = (arg) =>
  !arg ||
  arg.type === "FunctionExpression" ||
  arg.type === "ArrowFunctionExpression" ||
  arg.type === "ObjectExpression";
var staticName = (arg) => {
  if (arg?.type === "Literal" && typeof arg.value === "string")
    return arg.value;
  if (arg?.type === "TemplateLiteral" && !arg.expressions.length)
    return arg.quasis[0]?.value.cooked;
};
var requireNamedEffectFn = {
  createOnce: (context) => ({
    before: () => /effect|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      if (effectCall(context, node) !== "Effect.fn") return;
      const first = node.arguments[0];
      if (unnamed(first) || staticName(first)?.trim() === "")
        context.report({
          node,
          message:
            'Give this operation a span name with Effect.fn("Service.operation")(\u2026).',
        });
    },
  }),
};
var noDynamicSpanNames = {
  createOnce: (context) => ({
    before: () => /effect|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      const [first, second] = node.arguments;
      const method = effectCall(context, node);
      switch (method) {
        case "Effect.fn":
          if (unnamed(first) || staticName(first) !== void 0) return;
          break;
        case "Effect.withSpan":
        case "Effect.withSpanScoped":
          if (staticName(second)?.trim()) return;
          break;
        case "Effect.makeSpan":
        case "Effect.makeSpanScoped":
        case "Effect.useSpan":
          break;
        default:
          return;
      }
      if (!staticName(first)?.trim())
        context.report({
          node,
          message: `Use a non-empty literal span name for ${method}. Put request-specific values in safe span attributes.`,
        });
    },
  }),
};

// src/lib/oxlint/rules/prefer-effect-fn.ts
var factory = (name) =>
  name?.type === "Identifier" && /^make(?:[A-Z]|$)/.test(name.name);
var reusable = (fn) => {
  if (fn.type === "FunctionDeclaration") return !factory(fn.id);
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")
    return false;
  const parent = fn.parent;
  if (parent.type === "VariableDeclarator") return !factory(parent.id);
  if (parent.type === "PropertyDefinition") return !factory(parent.key);
  if (parent.type === "MethodDefinition")
    return parent.kind === "method" && !factory(parent.key);
  if (parent.type === "Property") {
    if (parent.kind !== "init" || factory(parent.key)) return false;
    return parent.parent.parent?.type !== "CallExpression";
  }
  return false;
};
var preferEffectFn = {
  createOnce: (context) => ({
    before: () => /effect|\\u/.test(context.sourceCode.text),
    CallExpression(node) {
      if (effectCall(context, node) !== "Effect.gen") return;
      let result = node;
      while (
        result.parent.type === "MemberExpression" &&
        !result.parent.computed &&
        result.parent.property.name === "pipe" &&
        result.parent.parent.type === "CallExpression"
      ) {
        const pipe = result.parent.parent;
        if (
          pipe.arguments.some(
            (arg) =>
              arg.type === "CallExpression" &&
              effectCall(context, arg) === "Effect.withSpan",
          )
        )
          return;
        result = pipe;
      }
      const parent = result.parent;
      const fn =
        parent.type === "ReturnStatement" &&
        parent.parent.type === "BlockStatement" &&
        parent.parent.body.length === 1
          ? parent.parent.parent
          : parent;
      if (fn && reusable(fn))
        context.report({
          node: node.callee,
          message:
            'Use Effect.fn("Service.operation") for a reusable generator. Reserve Effect.fnUntraced for documented hot paths or an existing span.',
        });
    },
  }),
};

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

// src/lib/oxlint/rules/require-openapi-annotations.ts
var apiSymbol = (context, node) => {
  if (node.type === "MemberExpression" && !node.computed) {
    const base = apiSymbol(context, node.object);
    if (base !== void 0)
      return base ? `${base}.${node.property.name}` : node.property.name;
  }
  if (node.type !== "Identifier") return;
  const binding = importBinding(context.sourceCode.getScope(node), node.name);
  if (binding?.parent?.type !== "ImportDeclaration") return;
  const match = /^effect\/(?:unstable\/)?http-api(?:\/(\w+))?$/.exec(
    binding.parent.source.value,
  );
  if (!match) return;
  if (binding.type === "ImportNamespaceSpecifier") return match[1] ?? "";
  if (
    binding.type === "ImportSpecifier" &&
    binding.imported.type === "Identifier"
  )
    return match[1]
      ? `${match[1]}.${binding.imported.name}`
      : binding.imported.name;
};
var chainedCall = (node) => {
  const member = node.parent;
  if (
    member.type !== "MemberExpression" ||
    member.computed ||
    member.object !== node
  )
    return;
  const call = member.parent;
  if (call.type === "CallExpression" && call.callee === member)
    return { name: member.property.name, call };
};
var nonempty = (value) => {
  if (value.type === "Literal")
    return typeof value.value === "string" && value.value.trim() !== "";
  if (value.type === "TemplateLiteral" && !value.expressions.length)
    return Boolean(value.quasis[0]?.value.cooked?.trim());
  return !(value.type === "Identifier" && value.name === "undefined");
};
var endpoint =
  /^HttpApiEndpoint\.(get|query|post|put|patch|delete|head|options)$/;
var requireOpenApiAnnotations = {
  createOnce: (context) => {
    const excluded = /* @__PURE__ */ new WeakSet();
    return {
      before: () => /http-api|\\u/.test(context.sourceCode.text),
      CallExpression(node) {
        const symbol = apiSymbol(context, node.callee);
        const custom = symbol === "HttpApiEndpoint.make";
        const isEndpoint = custom || (symbol && endpoint.test(symbol));
        if (
          !isEndpoint &&
          symbol !== "HttpApi.make" &&
          symbol !== "HttpApiGroup.make"
        )
          return;
        const definition = custom ? node.parent : node;
        if (
          definition.type !== "CallExpression" ||
          (custom && definition.callee !== node)
        )
          return;
        const required = [isEndpoint ? "summary" : "title", "description"];
        const fields = /* @__PURE__ */ new Map();
        const children = [];
        let chain = chainedCall(definition);
        let last = definition;
        while (chain) {
          const { name, call } = chain;
          last = call;
          chain = chainedCall(call);
          const [key, value] = call.arguments;
          if (name === "add" && symbol === "HttpApiGroup.make")
            children.push(...call.arguments);
          if (!key) continue;
          if (name === "annotate" && value) {
            const annotation = apiSymbol(context, key);
            if (annotation?.startsWith("OpenApi."))
              fields.set(
                annotation.slice("OpenApi.".length).toLowerCase(),
                value,
              );
          }
          if (
            name !== "annotateMerge" ||
            key.type !== "CallExpression" ||
            apiSymbol(context, key.callee) !== "OpenApi.annotations"
          )
            continue;
          const options = key.arguments[0];
          if (options?.type !== "ObjectExpression") continue;
          for (const prop of options.properties) {
            if (prop.type !== "Property") continue;
            if (!prop.computed && prop.key.type === "Identifier")
              fields.set(prop.key.name, prop.value);
            else if (
              prop.key.type === "Literal" &&
              typeof prop.key.value === "string"
            )
              fields.set(prop.key.value, prop.value);
          }
        }
        const exclude = fields.get("exclude");
        if (excluded.has(last)) return;
        if (
          symbol !== "HttpApi.make" &&
          exclude?.type === "Literal" &&
          exclude.value === true
        ) {
          for (const child of children) excluded.add(child);
          return;
        }
        const missing = required.filter((name) => {
          const field = fields.get(name);
          return !field || !nonempty(field);
        });
        if (missing.length)
          context.report({
            node: node.callee,
            message: `${symbol} requires non-empty OpenAPI annotations: ${missing.join(", ")}.`,
          });
      },
    };
  },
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
    "require-named-effect-fn": requireNamedEffectFn,
    "no-dynamic-span-names": noDynamicSpanNames,
    "prefer-effect-fn": preferEffectFn,
    "no-manual-effect-runtime-in-tests": noManualEffectRuntimeInTests,
    "prefer-redacted-config": preferRedactedConfig,
    "require-openapi-annotations": requireOpenApiAnnotations,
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
