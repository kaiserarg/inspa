/** Share (editor `share/ShareMenu.tsx`) over the daemon's `/api/share`. */
import type { EditorCommands, ShareCommands } from "@inspa/editor";

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    // The daemon takes a change only as JSON, also one that has nothing to say.
    ...(method === "GET" ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }),
  }).catch(() => {
    throw new Error("Inspa isn't responding. Check that it's still running.");
  });
  const said = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(said.error ?? "Couldn't share. Try again.");
  return said;
}

export function shareCommands(): Pick<EditorCommands, "share"> {
  const share: ShareCommands = {
    state: () => call("GET", "/share"),
    choosePlace: (place) => call("POST", "/share/place", { place }),
    signIn: (action) => call("POST", "/share/sign-in", { action }),
    create: (o) => call("POST", "/share/links", o),
    read: (id) => call("GET", `/share/links/${id}`),
    change: (id, to) => call("PATCH", `/share/links/${id}`, to),
    remove: async (id) => void (await call("DELETE", `/share/links/${id}`)),
    answer: (id, parent, body) => call("POST", `/share/links/${id}/comments`, { parent, body }),
    resolve: (id, comment, resolved) => call("PATCH", `/share/links/${id}/comments/${comment}`, { resolved }),
    designLink: () => call("GET", "/share/design-link"),
    chooseDesignLink: async (add) => void (await call("POST", "/share/design-link", { add })),
    github: () => call("GET", "/session/github-link"),
    sendGithub: (o) => call("POST", "/session/github-link", o),
    removeGithub: (pullRequest) => call("DELETE", "/session/github-link", { pullRequest }),
  };
  return { share };
}
