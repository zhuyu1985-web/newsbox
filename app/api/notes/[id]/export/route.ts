import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { exportNote, type ExportFormat } from "@/lib/services/note-export";
import { ServiceError } from "@/lib/services/errors";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const raw = (url.searchParams.get("format") ?? "md").toLowerCase();
  const format: ExportFormat = raw === "srt" || raw === "json" ? raw : "md";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const { body, mime, filename } = await exportNote(supabase, user.id, id, format);
    return new Response(body, {
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    });
  } catch (err) {
    const status = err instanceof ServiceError ? err.status : 500;
    console.error("[export] failed", { id, err });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "export failed" },
      { status }
    );
  }
}
