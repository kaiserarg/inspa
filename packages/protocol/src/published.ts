import { INSPA_PUBLISHED_COMMAND } from "./inspa-command.js";

/**
 * Whether `inspa` and the `@inspa/*` packages are on npm. While they aren't, nothing may print or run a command that
 * fetches them by name: it fails, and whoever registered the name would decide what runs. This is the one switch.
 *
 * Pure: no Node APIs, so the editor can import it.
 */
export const PACKAGES_PUBLISHED: boolean = false;

/** The CLI of an Inspa built from its source, as typed on a command line. */
const FROM_SOURCE = "node <inspa folder>/packages/cli/bin/inspa.js";

/** The command that starts inspa for someone who may not have an `inspa` command (`sub`, e.g. `--url …`). */
export function runInspaCommand(sub: string, published: boolean = PACKAGES_PUBLISHED): string {
  return `${published ? `npx ${INSPA_PUBLISHED_COMMAND}` : FROM_SOURCE} ${sub}`;
}

/** Said in place of an install command for a build plugin that can't be fetched. */
export const PLUGIN_NOT_PUBLISHED = `Inspa's build plugins aren't on npm yet. They come with Inspa built from its source (https://github.com/kaiserarg/inspa#install): run \`${FROM_SOURCE} init\` in your app's folder.`;
