// The Library screens: the project's own parts, what its pages repeat by hand, and adding a library.
import type { LibraryApi as EditorLibrary, LibraryEdits } from "@inspa/editor";
import type { Http } from "./http.js";

export interface LibraryApi {
  library?: EditorLibrary;
  libraryEdits?: Omit<LibraryEdits, "askForComponent">;
}

export function libraryApi({ call, postJson }: Http): Required<LibraryApi> {
  const at = (path: string, key: string, value: string) => `/api/library/${path}?${key}=${encodeURIComponent(value)}`;
  return {
    library: {
      load: () => call("/api/library"),
      repeats: async (src) =>
        (await call<{ repeats: Awaited<ReturnType<EditorLibrary["repeats"]>> }>(src ? at("repeats", "at", src) : "/api/library/repeats")).repeats,
      code: async (id) => (await call<{ code: string }>(at("code", "id", id))).code,
      libraries: () => call("/api/library/libraries"),
      findPackage: (input) => call(at("package", "q", input)),
      registryParts: async () => (await call<{ libraries: Awaited<ReturnType<EditorLibrary["registryParts"]>> }>("/api/library/registry-parts")).libraries,
      planPart: (link, name) => call(`${at("plan-from", "link", link)}&name=${encodeURIComponent(name)}`),
      findLink: (input) => call(at("link", "q", input)),
    },
    libraryEdits: {
      makeComponent: (req) => postJson("/api/library/component", req),
      notComponent: async (id) => void (await postJson("/api/library/not-component", { id })),
      setNote: async (id, text) => void (await postJson("/api/library/note", { id, text })),
      add: (id) => postJson("/api/library/add", { id }),
      addLink: (link) => postJson("/api/library/add-link", { link }),
      removeLink: (name) => postJson("/api/library/remove-link", { name }),
      useKey: async (req) => void (await postJson("/api/library/key", req)),
      removeKey: async (id) => void (await postJson("/api/library/remove-key", { id })),
      addParts: (names) => postJson("/api/library/add-parts", { names }),
      addFrom: (plan) => postJson("/api/library/add-from", { plan }),
      placePart: (req) => postJson("/api/library/place", req),
      setNewScreens: async (id) => void (await postJson("/api/library/new-screens", { id })),
    },
  };
}
