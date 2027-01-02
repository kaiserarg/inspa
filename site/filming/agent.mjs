// The AI in the website's pictures and films: the fake agent, taught the two requests they show. Load it into Inspa with
// NODE_OPTIONS=--import=<this file> and INSPA_AGENT=fake. INSPA_FILM_PACE (in milliseconds) makes it take its time.
//
//   "three versions of the board"   three pages for Lanewise, from ./versions
//   "who owns each deal"            the owner on every card of Dealfold's pipeline
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Inspa's own built file, so this changes the agent that the running app uses.
const { FakeAgent } = await import(new URL("../../packages/core/dist/agent/fake.js", import.meta.url));

const PACE = Number(process.env.INSPA_FILM_PACE ?? 0);
const VERSIONS = [
  ["ByPerson", "by-person"],
  ["Grouped", "grouped"],
  ["NextUp", "next-up"],
];
const version = (name) => new URL(`./versions/${name}`, import.meta.url);

/** What a request does: `file(path, change)` changes a file of the app, `read(path)` says that one is read. */
async function threeVersions({ cwd, file, read }) {
  await read("src/pages/Board.jsx");
  await read("src/data/tasks.js");
  for (const [name] of VERSIONS) await file(`src/pages/${name}.jsx`, (to) => copyFileSync(version(`${name}.jsx`), to));
  await file("src/versions.css", (to) => copyFileSync(version("versions.css"), to));
  let main = readFileSync(join(cwd, "src/main.jsx"), "utf8");
  for (const [name, path] of VERSIONS)
    main = main
      .replace('import Board from "./pages/Board.jsx";\n', `$&import ${name} from "./pages/${name}.jsx";\n`)
      .replace('<Route path="/my-tasks"', `<Route path="/${path}" element={<${name} />} />\n        $&`);
  await file("src/main.jsx", (to) => writeFileSync(to, main));
  return "Here are three versions of the board: by person, grouped as a list, and what's next up. Your board is as it was.";
}

async function dealOwners({ file, read }) {
  await read("src/components/DealCard.jsx");
  await read("src/components/Owner.jsx");
  await file("src/components/DealCard.jsx", (to) =>
    writeFileSync(
      to,
      readFileSync(to, "utf8")
        .replace('import { useDeals } from "../useDeals.jsx";\n', '$&import Owner from "./Owner.jsx";\n')
        .replace('      <div className="deal-foot">', "      <Owner name={deal.owner} />\n$&"),
    ),
  );
  await file("src/app.css", (to) =>
    writeFileSync(
      to,
      readFileSync(to, "utf8").replace(
        "  justify-content: space-between;\n  min-height: 28px;\n",
        "$&  margin-top: calc(var(--space) * 0.3);\n  padding-top: calc(var(--space) * 0.25);\n  border-top: 1px solid var(--line);\n",
      ),
    ),
  );
  return "Every deal now shows who owns it. I used the Owner component from your company page.";
}

const run = FakeAgent.prototype.run;
FakeAgent.prototype.run = async function (task, opts) {
  const job = /three versions of the board/.test(task.prompt) ? threeVersions : /who owns each deal/.test(task.prompt) ? dealOwners : null;
  if (!job) return run.call(this, task, opts);
  const pause = () => new Promise((resolve) => setTimeout(resolve, PACE));
  const changedFiles = [];
  const summary = await job({
    cwd: opts.cwd,
    async read(path) {
      opts.onEvent?.({ type: "tool", tool: "Read", message: `Read ${path}` });
      await pause();
    },
    async file(path, change) {
      opts.beforeWrite?.(path);
      change(join(opts.cwd, path));
      opts.onEvent?.({ type: "file-changed", message: `Wrote ${path}`, file: path });
      changedFiles.push(path);
      await pause();
    },
  });
  return { changedFiles, summary, mode: "open", announced: true };
};
