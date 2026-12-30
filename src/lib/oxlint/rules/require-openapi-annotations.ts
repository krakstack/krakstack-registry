import type { Context, ESTree, Rule } from "@oxlint/plugins";
import { importBinding } from "../imports";

// Resolve barrel, namespace and direct imports, including renamed bindings.
const apiSymbol = (context: Context, node: ESTree.Node): string | undefined => {
  if (node.type === "MemberExpression" && !node.computed) {
    const base = apiSymbol(context, node.object);
    if (base !== undefined)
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

const chainedCall = (node: ESTree.CallExpression) => {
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

const nonempty = (value: ESTree.Node) => {
  if (value.type === "Literal")
    return typeof value.value === "string" && value.value.trim() !== "";
  if (value.type === "TemplateLiteral" && !value.expressions.length)
    return Boolean(value.quasis[0]?.value.cooked?.trim());
  return !(value.type === "Identifier" && value.name === "undefined");
};

const endpoint =
  /^HttpApiEndpoint\.(get|query|post|put|patch|delete|head|options)$/;

export const requireOpenApiAnnotations: Rule = {
  createOnce: (context) => {
    // Group constructors are visited before the endpoints passed to .add().
    const excluded = new WeakSet<ESTree.Node>();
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
        const fields = new Map<string, ESTree.Node>();
        const children: ESTree.Node[] = [];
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
