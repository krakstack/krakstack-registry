import type { Context, ESTree, Rule } from "@oxlint/plugins";
import { importsValues } from "../imports";

// Only headless roots with a matching EffectCN control need styled parts.
const controls = new Set([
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

const controlName = (
  specifier: ESTree.ImportDeclaration["specifiers"][number],
) => {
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

// Only include parts that take the same content as the kit method.
// ComboboxButton and ComboboxTrigger supply their own label or icon.
const styledParts = new Map([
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

const checkView = (
  context: Context,
  call: ESTree.CallExpression,
  control: string,
) => {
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

export const preferEffectcn: Rule = {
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
          // Test hosts also import component identities to dispatch events.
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
