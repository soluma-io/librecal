import type { ReactNode } from "react";
import { PAGE_CLASS } from "@/components/page-header";

/** A page body with an optional sheet beside it; the layout makes room for the sheet at wide. */
export function ShellView({ children, sheet }: { children: ReactNode; sheet?: ReactNode }) {
  return (
    <>
      <div className={PAGE_CLASS}>{children}</div>
      {sheet}
    </>
  );
}
