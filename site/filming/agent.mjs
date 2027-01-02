// The AI in the website's pictures and films: the fake agent, taught the four requests they show. Load it into Inspa with
// NODE_OPTIONS=--import=<this file> and INSPA_AGENT=fake. INSPA_FILM_PACE (in milliseconds) makes it take its time.
//
//   "three versions of the board"   three pages for Lanewise, from ./versions
//   "who owns each deal"            the owner on every card of Dealfold's pipeline
//   "why this week was better"      a note beside the best week in Lanewise's chart
//   "Share board"                   a prototype of the window that Lanewise's button opens, from ./share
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

async function weekNote({ cwd, read, file }) {
  await read("src/pages/Reports.jsx");
  await file("src/components/Note.jsx", (to) => copyFileSync(new URL("./note/Note.jsx", import.meta.url), to));
  await file("src/components/note.css", (to) => copyFileSync(new URL("./note/note.css", import.meta.url), to));
  await file("src/pages/Reports.jsx", (to) => {
    const code = readFileSync(join(cwd, "src/pages/Reports.jsx"), "utf8");
    writeFileSync(
      to,
      code
        .replace("import Page from", 'import Note from "../components/Note.jsx";\nimport Page from')
        .replace(
          "              <b>{count}</b>",
          '              <b>\n                {week === "2 Mar" && <Note>Shorter sign-up went live</Note>}\n                {count}\n              </b>',
        ),
    );
  });
  return "The best week now says why, right beside its bar. The reason comes from your Done column.";
}

async function shareWindow({ cwd, file, read, prompt }) {
  const folder = prompt.match(/inspa\/drafts\/[\w-]+/)[0];
  const button =
    readFileSync(join(cwd, "src/pages/Board.jsx"), "utf8")
      .split("\n")
      .findIndex((line) => line.includes('className="button"')) + 1;
  await read("src/pages/Board.jsx");
  await read("src/components/Avatar.jsx");
  await file(`${folder}/share.css`, (to) => copyFileSync(new URL("./share/share.css", import.meta.url), to));
  await file(`${folder}/A.tsx`, (to) => copyFileSync(new URL("./share/A.tsx", import.meta.url), to));
  const steps = [
    { id: "board", name: "Board", note: "Click Share board", route: "/" },
    { id: "share", name: "Share window", note: "Opens over the board", screen: folder.split("/").at(-1), over: "/" },
  ];
  const links = [
    { from: "board", to: "share", src: `src/pages/Board.jsx:${button}`, text: "Share board", when: "click", motion: "rise", ms: 260, feel: "soft" },
  ];
  const pretend = [{ what: "Sending the invite", why: "No email service found in this project" }];
  await file(`${folder}/prototype.json`, (to) => writeFileSync(to, JSON.stringify({ title: "Share a board", steps, links, pretend }, null, 2)));
  return "Share board now opens a window in a prototype. It uses your Avatar and your colors. Press Play to click through it.";
}

const run = FakeAgent.prototype.run;
FakeAgent.prototype.run = async function (task, opts) {
  const jobs = [
    [/three versions of the board/, threeVersions],
    [/who owns each deal/, dealOwners],
    [/why this week was better/, weekNote],
    [/what Share board opens/, shareWindow],
  ];
  const job = jobs.find(([words]) => words.test(task.prompt))?.[1];
  if (!job) return run.call(this, task, opts);
  const pause = () => new Promise((resolve) => setTimeout(resolve, PACE));
  const changedFiles = [];
  const summary = await job({
    cwd: opts.cwd,
    prompt: task.prompt,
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
