import { declareValuePlugin, PluginKind } from "@stryker-mutator/api/plugin";

const STYLE_HELPERS = new Set(["cn", "cva", "clsx", "classNames", "twMerge"]);
const REASON = "Style only: Tailwind classes, which unit tests do not assert";

const isClassNameKey = (key) =>
  (key.type === "Identifier" && key.name === "className") ||
  (key.type === "StringLiteral" && key.value === "className");

export const strykerPlugins = [
  declareValuePlugin(PluginKind.Ignore, "style-only", {
    shouldIgnore(path) {
      if (path.isJSXAttribute() && path.node.name.name === "className") {
        return REASON;
      }
      if (path.isObjectProperty() && isClassNameKey(path.node.key)) {
        return REASON;
      }
      if (
        path.isCallExpression() &&
        path.node.callee.type === "Identifier" &&
        STYLE_HELPERS.has(path.node.callee.name)
      ) {
        return REASON;
      }
      return undefined;
    },
  }),
];
