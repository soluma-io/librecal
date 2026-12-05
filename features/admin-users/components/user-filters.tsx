"use client";

import { useRef } from "react";
import { Input } from "@/components/ui/input";

const SELECT_CLASS = "h-7 shrink-0 rounded-md border border-input bg-background px-2 text-sm";

/** The users view row: search, role and status. A GET form; changing a select submits it. */
export function UserFilters({ query, role, status }: { query?: string; role?: string; status?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const submit = () => form.current?.requestSubmit();
  return (
    <form ref={form} role="search" className="flex items-center gap-2">
      <Input name="q" defaultValue={query ?? ""} placeholder="Search name, email or username" aria-label="Search users" className="h-7 w-64 shrink-0 rounded-md" />
      <select name="role" defaultValue={role ?? ""} aria-label="Role" onChange={submit} className={SELECT_CLASS}>
        <option value="">Role: all</option>
        <option value="admin">Administrators</option>
        <option value="user">Members</option>
      </select>
      <select name="status" defaultValue={status ?? ""} aria-label="Status" onChange={submit} className={SELECT_CLASS}>
        <option value="">Status: any</option>
        <option value="active">Active</option>
        <option value="disabled">Disabled</option>
      </select>
    </form>
  );
}
