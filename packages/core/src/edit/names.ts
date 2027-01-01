/** Which declaration a name in the code means. */
import { createHash } from "node:crypto";
import ts = require("typescript");

function binds(name: ts.BindingName, wanted: string): boolean {
  if (ts.isIdentifier(name)) return name.text === wanted;
  return name.elements.some((e) => !ts.isOmittedExpression(e) && binds(e.name, wanted));
}

const hash = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 16);

function functionName(f: ts.Node): string {
  if ((ts.isFunctionDeclaration(f) || ts.isMethodDeclaration(f) || ts.isFunctionExpression(f)) && f.name) return f.name.getText();
  const p = f.parent;
  if (p && ts.isVariableDeclaration(p)) return p.name.getText();
  // A callback: what it is given to tells `rows.map(r => …)` from `users.map(r => …)`.
  return p && ts.isCallExpression(p) ? p.expression.getText() : "";
}

/**
 * What declares `name` for the code at `at`, when that is inside a component: the same answer in two places means the same
 * value. Null when it comes from the top of the file, or from nowhere in it.
 */
export function declaredBy(at: ts.Node, name: string): string | null {
  let found: string | null = null;
  const owners: string[] = [];
  for (let n: ts.Node | undefined = at.parent; n && !ts.isSourceFile(n); n = n.parent) {
    if (found === null) {
      if (ts.isFunctionLike(n)) {
        const p = n.parameters.find((x) => binds(x.name, name));
        if (p) found = p.getText();
      }
      if (ts.isBlock(n) || ts.isCaseClause(n) || ts.isDefaultClause(n))
        for (const st of n.statements) {
          if (ts.isVariableStatement(st)) {
            const d = st.declarationList.declarations.find((x) => binds(x.name, name));
            if (d) found = d.getText();
          } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === name) found = st.getText();
        }
      if ((ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isForStatement(n)) && n.initializer && ts.isVariableDeclarationList(n.initializer))
        if (n.initializer.declarations.some((x) => binds(x.name, name))) found = n.getText().slice(0, 200);
    }
    if (found !== null && ts.isFunctionLike(n)) owners.push(functionName(n));
  }
  return found === null ? null : hash([...owners, found].join("\n"));
}

/** Whether `sf` declares `name` at its top. */
export function declares(sf: ts.SourceFile, name: string): boolean {
  return sf.statements.some((st) =>
    ts.isVariableStatement(st)
      ? st.declarationList.declarations.some((d) => binds(d.name, name))
      : (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name?.text === name,
  );
}
