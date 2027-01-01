// What open.html makes of the text after the # of its address. The rules are the app's own, in
// apps/desktop/src-tauri/src/deep_link.rs: a link the app would refuse gets no button here.

/** A GitHub account or organisation name: letters, digits and single hyphens, 1 to 39 characters. */
const isOwner = (s) => /^[A-Za-z0-9-]{1,39}$/.test(s) && !s.startsWith("-") && !s.endsWith("-") && !s.includes("--");

/** A GitHub repository name: letters, digits, ".", "_", "-", 1 to 100 characters, not hidden. */
const isRepo = (s) => /^[A-Za-z0-9._-]{1,100}$/.test(s) && !s.startsWith(".") && !s.startsWith("-") && !s.endsWith(".git");

/** A pull request number: up to 9 digits, no leading zero. */
const isNumber = (s) => /^[1-9][0-9]{0,8}$/.test(s);

/** The pull request in `#owner/repo/pull/12`, or null when it isn't exactly that. */
export function parsePull(hash) {
  const parts = hash.replace(/^#/, "").split("/");
  if (parts.length !== 4) return null;
  const [owner, repo, pull, number] = parts;
  if (!isOwner(owner) || !isRepo(repo) || pull !== "pull" || !isNumber(number)) return null;
  return { owner, repo, number };
}

/** The link that opens it in the app. The checked characters need no encoding. */
export const appLink = ({ owner, repo, number }) => `inspa://open?v=1&host=github.com&owner=${owner}&repo=${repo}&pr=${number}`;

/** A phone or tablet, which has no Inspa. An iPad says it is a Mac, so it is told apart by its touch screen. */
export const isPhone = ({ userAgent = "", maxTouchPoints = 0 }) =>
  /Android|iPhone|iPad|iPod|Mobile/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
