import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth/verify-extension-auth";
import { upsertNote, attachTags } from "@/lib/services/notes-write";

export async function POST(request: Request) {
  const auth = await verifyAuth(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { user, supabase } = auth;

  try {
    const body = await request.json();
    const {
      source_url,
      title,
      excerpt,
      content_html,
      content_text,
      cover_image_url,
      author,
      site_name,
      published_at,
      content_type = "article",
      folder_id,
      tag_ids,
    } = body;

    if (!source_url) {
      return NextResponse.json(
        { error: "source_url is required" },
        { status: 400 }
      );
    }

    const { noteId, isNew } = await upsertNote(supabase, user.id, {
      source_url,
      title,
      excerpt,
      content_html,
      content_text,
      cover_image_url,
      author,
      site_name,
      published_at,
      content_type,
      folder_id,
    });

    // Handle tags（更新时覆盖既有标签）
    if (tag_ids && tag_ids.length > 0) {
      await attachTags(supabase, user.id, noteId, tag_ids, !isNew);
    }

    // If content is missing or too short, trigger server-side capture
    const needsCapture = !content_html || content_html.length < 100;
    if (needsCapture) {
      // Fire-and-forget: trigger capture asynchronously
      const captureUrl = new URL("/api/capture", request.url);
      fetch(captureUrl.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Forward auth header so capture API can verify
          ...(request.headers.get("Authorization")
            ? { Authorization: request.headers.get("Authorization")! }
            : {}),
        },
        body: JSON.stringify({ noteId, url: source_url }),
      }).catch(() => {
        // Ignore capture errors - the note is already saved
      });
    }

    return NextResponse.json({
      success: true,
      noteId,
      isNew,
      needsCapture,
    });
  } catch (error) {
    console.error("[extension/save] Error:", error);
    return NextResponse.json(
      { error: "Failed to save note" },
      { status: 500 }
    );
  }
}
