# inspa

Copyright 2026 Bradley Huang. Open source under the [Apache License 2.0](LICENSE).

The Inspa CLI.
Run it from your React + Vite app's folder:

Neither `inspa` nor its plugins are on npm yet, so [build it from its source](../../README.md#install) first.
Then, in your app's folder, write `node <inspa folder>/packages/cli/bin/inspa.js` where these lines say `inspa`:

```sh
inspa init     # adds the plugin to vite.config
inspa          # starts your dev server and opens the Inspa UI
inspa doctor   # checks your setup
```

`inspa --help` lists every command and option.
