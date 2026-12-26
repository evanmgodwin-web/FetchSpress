import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/format";
import { PICTURE_SIZES, variantPath } from "@/lib/pictures";
import { resizePicture } from "@/lib/resize";

export const runtime = "nodejs";

// Only the signed-in person's own browser may keep the picture; a file's content never changes, so it can keep it for a year.
const KEEP = "private, max-age=31536000, immutable";
const picture = (body: Uint8Array | Blob, type: string) => new NextResponse(body as BodyInit, { headers: { "content-type": type, "cache-control": KEEP } });

/**
 * A product or supplier picture, in a small size (decision 325). Everything is read as the signed-in person, so row-level
 * security decides who may see it. The smaller copy is made the first time it is asked for and stored for the next time.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const size = request.nextUrl.searchParams.get("s") === "large" ? "large" : "thumb";
  const missing = () => new NextResponse(null, { status: 404 });
  if (!UUID_RE.test(fileId)) return missing();
  const supabase = await createClient();
  const { data } = await supabase.from("files").select("workspace_id, storage_path").eq("id", fileId).maybeSingle();
  const file = data as { workspace_id: string; storage_path: string } | null;
  if (!file) return missing();
  const bucket = supabase.storage.from("workspace-files");

  const path = variantPath(file.workspace_id, fileId, size);
  const kept = await bucket.download(path);
  if (kept.data) return picture(kept.data, "image/webp");

  const original = await bucket.download(file.storage_path);
  if (!original.data) return missing();
  const small = await resizePicture(new Uint8Array(await original.data.arrayBuffer()), PICTURE_SIZES[size]);
  if (small) {
    // A copy that cannot be stored (or was stored a moment ago by another request) is still shown.
    await bucket.upload(path, small, { contentType: "image/webp", upsert: false });
    return picture(small, "image/webp");
  }
  // A picture that cannot be resized is sent from storage as it is.
  const signed = await bucket.createSignedUrl(file.storage_path, 3600);
  return signed.data ? NextResponse.redirect(signed.data.signedUrl) : missing();
}
