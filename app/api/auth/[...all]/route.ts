import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

// Resolve the auth instance per request so env is read at runtime, not at build time.
// Resolved per request: each organization has its own instance (lib/auth/server.ts).
export const GET = async (request: Request) => toNextJsHandler(await getAuth()).GET(request);
export const POST = async (request: Request) => toNextJsHandler(await getAuth()).POST(request);
