import fs from "node:fs";
import { Readable } from "node:stream";
import { requireApiSession } from "@/lib/auth/dal";
import { backupPath } from "@/lib/backup/backup";
import { backupDir } from "@/lib/backup/location";

/** GET /api/backup?name=finance-YYYY-MM-DD-HHMMSS-kind.db downloads that backup. */
export async function GET(request: Request): Promise<Response> {
  const session = await requireApiSession();
  if (session instanceof Response) return session;
  const name = new URL(request.url).searchParams.get("name") ?? "";
  const file = backupPath(backupDir(), name);
  if (!file) return Response.json({ error: "not found" }, { status: 404 });
  // Streamed rather than read into memory: the database only grows.
  const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream<Uint8Array>;
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Length": String(fs.statSync(file).size),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
