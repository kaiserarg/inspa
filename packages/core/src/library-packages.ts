/**
 * A React library added by its package name: how what a person types names a package, and which components an installed
 * one exports. Nothing here runs the package; its types (or, without them, its code) are read as text.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts = require("typescript");

/** npm's rule for a package name. */
const NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i;

export const isPackageName = (name: string): boolean => name.length <= 214 && NAME.test(name);

/** The words of an install command that are no package. */
const INSTALL = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:install|i|add))\s+/i;

/**
 * The package a person means: a name (`@acme/ui`, `antd@5`), an install command or an npm link. `spec` is what to ask the
 * registry for. Null when it names none; nothing that starts with `-` gets through to a command.
 */
export function parsePackageInput(input: string): { name: string; spec: string } | null {
  let text = input.trim();
  const link = /^(?:https?:\/\/)?(?:www\.)?npmjs\.(?:com|org)\/package\/((?:@[^/?#]+\/)?[^/?#@]+)(?:\/v\/([\w.+-]+))?\/?(?:[?#].*)?$/i.exec(text);
  if (link) text = link[2] ? `${link[1]}@${link[2]}` : link[1]!;
  else if (INSTALL.test(text))
    text =
      text
        .replace(INSTALL, "")
        .split(/\s+/)
        .find((word) => !word.startsWith("-")) ?? "";
  const at = text.lastIndexOf("@");
  const [name, version] = at > 0 ? [text.slice(0, at), text.slice(at + 1)] : [text, ""];
  if (!isPackageName(name) || (version && !/^[\w.+~^-]+$/.test(version))) return null;
  return { name, spec: version ? `${name}@${version}` : name };
}

/** Where a package is installed, here or further up. */
export function installedAt(root: string, name: string): string | null {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    const at = path.join(dir, "node_modules", name);
    if (existsSync(path.join(at, "package.json"))) return at;
    if (path.dirname(dir) === dir) return null;
  }
}

/** One component a package exports. */
export interface PackageComponent {
  name: string;
  /** It can hold words. */
  takesChildren: boolean;
  /** It can't be drawn without being given something. */
  needsProps: boolean;
}

/** A component's name: `Button`, not `theme`, `useToast`, `SIZES` or a provider that shows nothing. */
const COMPONENT = /^[A-Z](?=\w*[a-z])[A-Za-z0-9]*$/;
const NOT_SHOWN = /(Provider|Context|Consumer|Error|Props|Theme)$/;

const cache = new Map<string, PackageComponent[]>();

/** The components `name` exports, as the project at `root` would import them; empty when it isn't installed. */
export function packageComponents(root: string, name: string): PackageComponent[] {
  const dir = installedAt(root, name);
  if (!dir) return [];
  let version: string;
  try {
    version = String((JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { version?: unknown }).version);
  } catch {
    return [];
  }
  const key = `${dir}@${version}`;
  let found = cache.get(key);
  if (!found) cache.set(key, (found = read(root, name)));
  return found;
}

function read(root: string, name: string): PackageComponent[] {
  const options: ts.CompilerOptions = {
    allowJs: true,
    checkJs: false,
    maxNodeModuleJsDepth: 2,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    skipLibCheck: true,
    noEmit: true,
    strict: true,
    types: [],
  };
  const from = path.join(path.resolve(root), "inspa-library.tsx");
  const file = ts.resolveModuleName(name, from, options, ts.sys).resolvedModule?.resolvedFileName;
  if (!file) return [];
  const program = ts.createProgram([file], options);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) return [];
  const out: PackageComponent[] = [];
  for (const exported of checker.getExportsOfModule(module)) {
    const id = exported.getName();
    if (!COMPONENT.test(id) || NOT_SHOWN.test(id)) continue;
    const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    if (!(symbol.flags & ts.SymbolFlags.Value) || symbol.flags & ts.SymbolFlags.Enum) continue;
    const type = checker.getTypeOfSymbolAtLocation(symbol, source);
    // Code without types says nothing about what it is: the name is all there is to go by.
    if (type.flags & ts.TypeFlags.Any) {
      out.push({ name: id, takesChildren: false, needsProps: false });
      continue;
    }
    const call = type.getCallSignatures()[0];
    const signature = call ?? type.getConstructSignatures()[0];
    if (!signature || signature.getParameters().length > 2) continue;
    // A class is a component when what it makes can render.
    if (!call && !signature.getReturnType().getProperty("render")) continue;
    const param = signature.getParameters()[0];
    const props = param && checker.getTypeOfSymbolAtLocation(param, source);
    // A function of a string or a number is a helper, not a component.
    if (props && props.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike)) continue;
    const own = props ? props.getProperties() : [];
    out.push({
      name: id,
      takesChildren: own.some((p) => p.getName() === "children"),
      needsProps: own.some((p) => p.getName() !== "children" && !(p.flags & ts.SymbolFlags.Optional)),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
