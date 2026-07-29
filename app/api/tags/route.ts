import { createClient } from "@/lib/supabase/server";
import { NextRequest, NextResponse } from "next/server";
import { listTags, createTag } from "@/lib/services/tags-write";
import { ServiceError } from "@/lib/services/errors";

// GET /api/tags - Fetch all tags for the current user
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const includeArchived = searchParams.get("include_archived") === "true";
    const includeCounts = searchParams.get("include_counts") !== "false"; // default true

    try {
      const tags = await listTags(supabase, user.id, { includeArchived, includeCounts });
      return NextResponse.json({ tags });
    } catch (tagsError) {
      console.error("Error fetching tags (new schema):", tagsError);

      // Fallback query with basic columns only (for pre-migration DBs)
      const fallbackQuery = supabase
        .from("tags")
        .select(
          includeCounts
            ? `id, user_id, name, color, created_at, note_tags(count)`
            : `id, user_id, name, color, created_at`
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: true });

      const { data: fallbackData, error: fallbackError } = await fallbackQuery;
      if (fallbackError) {
        console.error("Error fetching tags (fallback):", fallbackError);
        return NextResponse.json(
          { error: "Failed to fetch tags. Please run database migration 006_add_tag_management.sql" },
          { status: 500 }
        );
      }

      const transformedData = fallbackData?.map((tag: any) => ({
        id: tag.id,
        user_id: tag.user_id,
        name: tag.name,
        color: tag.color,
        icon: null,
        parent_id: null,
        position: 0,
        archived_at: null,
        created_at: tag.created_at,
        note_count: includeCounts ? tag.note_tags?.[0]?.count || 0 : 0,
        children: [],
      }));

      return NextResponse.json({ tags: transformedData || [] });
    }
  } catch (error) {
    console.error("Unexpected error in GET /api/tags:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// POST /api/tags - Create a new tag
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { name, color, icon, parent_id } = body;

    try {
      const tag = await createTag(supabase, user.id, { name, color, icon, parent_id });
      return NextResponse.json({ tag }, { status: 201 });
    } catch (err) {
      if (err instanceof ServiceError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  } catch (error) {
    console.error("Unexpected error in POST /api/tags:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
