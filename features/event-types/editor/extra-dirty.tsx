"use client";

import { createContext, useContext, useEffect, useId } from "react";

/** Reports one form's unsaved changes to the editor around it, under a key of the form's own. */
type Report = (key: string, dirty: boolean) => void;

export const ExtraDirtyContext = createContext<Report | null>(null);

/**
 * For a form the editor's Save sends along (a team's hosts, a managed type's assignments): tells the
 * editor whether it holds unsaved changes, so its Save bar says so. Outside an editor, or with
 * `dirty` null, it does nothing.
 */
export function useReportEditorDirty(dirty: boolean | null) {
  const report = useContext(ExtraDirtyContext);
  const key = useId();
  useEffect(() => {
    if (!report || dirty === null) return;
    report(key, dirty);
    return () => report(key, false);
  }, [report, key, dirty]);
}
