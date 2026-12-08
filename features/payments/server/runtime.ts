import { sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import { enqueue } from "@/lib/jobs/enqueue";
import type { TxEnqueue } from "./service";

/** Enqueues inside the caller's transaction from the web process (the worker has its own). */
export const enqueueInTx: TxEnqueue = async (tx, key, payload, options) => {
  await enqueue(key, payload, { ...options, db: fromDrizzle(tx, sql) });
};
