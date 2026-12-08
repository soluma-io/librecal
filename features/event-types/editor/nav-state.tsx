"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import type { SectionKey } from "./sections";

type NavState = {
  /** Sections holding a field with an error, in nav order: the sidebar marks them. */
  invalid: SectionKey[];
  setInvalid: (sections: SectionKey[]) => void;
};

const EditorNavContext = createContext<NavState>({ invalid: [], setInvalid: () => {} });

/**
 * Sits in the dashboard layout, around both the sidebar and the page: the editor's form reports
 * which sections hold an error, and the editor's nav in the sidebar marks them.
 */
export function EditorNavProvider({ children }: { children: ReactNode }) {
  const [invalid, setInvalidState] = useState<SectionKey[]>([]);
  const setInvalid = useCallback(
    (sections: SectionKey[]) => setInvalidState((prev) => (prev.join() === sections.join() ? prev : sections)),
    [],
  );
  const value = useMemo(() => ({ invalid, setInvalid }), [invalid, setInvalid]);
  return <EditorNavContext.Provider value={value}>{children}</EditorNavContext.Provider>;
}

export const useEditorNav = () => useContext(EditorNavContext);
