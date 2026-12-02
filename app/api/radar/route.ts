// POST /api/radar - runs the pipeline and streams progress as Server-Sent Events.
import { runRadar } from "@/lib/pipeline";
import { friendlyError } from "@/lib/errors";
import type { RadarEvent, RadarRequest } from "@/lib/types";

// Fetching and reading pages can take a while.
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: RadarRequest;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const lookingFor = String(body.lookingFor || "").trim().slice(0, 1000);
  const profile = String(body.profile || "").trim().slice(0, 1500);
  if (!lookingFor) return Response.json({ error: "Tell us what you are looking for." }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const emit = (e: RadarEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          closed = true; // client went away
        }
      };
      try {
        await runRadar({ lookingFor, profile, categories: Array.isArray(body.categories) ? body.categories : [] }, emit);
      } catch (err) {
        console.error("[radar] fatal:", err);
        emit({ type: "error", message: friendlyError(err) });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
