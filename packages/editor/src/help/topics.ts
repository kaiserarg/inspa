/** What Help says. Each answer holds for any app, in the words the screens use. `⌘` is Ctrl on Windows and Linux. */
export interface Topic {
  q: string;
  a: string;
  /** The docs page that says more (site/docs), and the heading on it. */
  page: string;
  section?: string;
}

export const TOPICS: ReadonlyArray<{ title: string; topics: readonly Topic[] }> = [
  {
    title: "Changing your app",
    topics: [
      {
        q: "Change something by asking",
        a: "Type what you want in the message box and send it. To change one thing, choose Edit, click it on the page, then type. Press ⌘↵ to get three versions, each on a page of its own.",
        page: "chat",
      },
      {
        q: "Change something by hand",
        a: "Choose Edit at the bottom and click anything on a page. Change its size, font, text and colors in the panel on the right. Double-click text to rewrite it. Changes save as you go.",
        page: "edit-by-hand",
      },
      {
        q: "Undo a change",
        a: "⌘Z undoes the last change. History, on the left, lists every change, and you can go back to any of them.",
        page: "designs",
        section: "undo",
      },
      {
        q: "What happens to my original app",
        a: "If you opened an existing app, your first change starts a design, which is a separate copy. Your original app isn't touched. Switch between them from the design's name at the top. If you started the project in Inspa, changes go straight into it.",
        page: "designs",
        section: "designs",
      },
      {
        q: "Export my changes",
        a: "Use Export, at the top right, to create a GitHub pull request or save images, a patch or the code. To save a design into your app's own files, open the design's name at the top and choose Put in app.",
        page: "export",
      },
    ],
  },
  {
    title: "Fixing problems",
    topics: [
      {
        q: "My app doesn't start",
        a: "The last lines of its log usually say what's missing. Most often it's packages that aren't installed, or settings from a .env file. Use Copy for your agent to hand the whole message to your coding agent.",
        page: "troubleshooting",
        section: "my-app-doesn-t-start",
      },
      {
        q: "A page is empty or shows an error",
        a: "You're looking at your real app, so a page may need you to sign in or your server to be running. Sign in on the page itself, or ask in the chat for sample data.",
        page: "troubleshooting",
        section: "a-page-is-empty-or-shows-an-error",
      },
      {
        q: "The chat doesn't answer",
        a: "The chat uses your own Claude Code or Codex plan. Check that you're signed in under Settings, then LLM connectors and GitHub.",
        page: "troubleshooting",
        section: "the-chat-doesn-t-answer",
      },
      {
        q: "I can't create a pull request",
        a: "Check that GitHub is connected under Settings, then LLM connectors and GitHub. The project has to be on GitHub too. If it isn't, open Export and choose GitHub repository.",
        page: "troubleshooting",
        section: "i-can-t-create-a-pull-request",
      },
    ],
  },
];
