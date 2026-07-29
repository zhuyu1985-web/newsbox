import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { searchEvidence } from "@/lib/services/knowledge-search";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const queryRaw = typeof body?.query === "string" ? body.query : "";
    const query = queryRaw.trim();
    const limit =
      typeof body?.limit === "number" ? Math.min(Math.max(body.limit, 1), 50) : 24;

    if (!query) {
      return NextResponse.json({ error: "query is required" }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const evidence = await searchEvidence(supabase, user.id, query, limit);
    return NextResponse.json({ query, evidence });
  } catch (error) {
    console.error("API Error in /api/knowledge/search:", error);
    return NextResponse.json(
      {
        error: "Server error",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
