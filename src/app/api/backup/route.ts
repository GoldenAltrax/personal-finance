import fs from "node:fs";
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
  return new Response(fs.readFileSync(file), {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
