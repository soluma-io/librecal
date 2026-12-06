"use client";

import { createContext, useContext } from "react";
import { applyServerText, type ServerTextTable } from "./server-text";

const EMPTY: ServerTextTable = { exact: {}, patterns: [] };
const ServerTextContext = createContext<ServerTextTable>(EMPTY);

export function ServerTextProvider({ table, children }: { table: ServerTextTable; children: React.ReactNode }) {
  return <ServerTextContext.Provider value={table}>{children}</ServerTextContext.Provider>;
}

/** Maps the English text a server action or schema sent back to the page's language; unknown text passes through. */
export function useServerText() {
  const table = useContext(ServerTextContext);
  return <T extends string | undefined>(text: T): T => (text === undefined ? text : (applyServerText(table, text) as T));
}
