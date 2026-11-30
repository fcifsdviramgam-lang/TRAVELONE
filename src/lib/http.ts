import { NextResponse } from "next/server";
import type { ZodTypeAny, z } from "zod";

export async function parseJsonBody<T extends ZodTypeAny>(
  req: Request,
  schema: T
): Promise<{ data: z.infer<T>; error: null } | { data: null; error: NextResponse }> {
  const body = await readJsonBody(req);
  if (body.error) return { data: null, error: body.error };

  const parsed = schema.safeParse(body.data);
  if (!parsed.success) {
    return {
      data: null,
      error: NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request payload." },
        { status: 400 }
      ),
    };
  }

  return { data: parsed.data, error: null };
}

export async function readJsonBody(
  req: Request,
  maxBytes = 1024 * 1024
): Promise<{ data: unknown; error: null } | { data: null; error: NextResponse }> {
  const body = await readRequestBody(req, maxBytes);
  if (body.error) return { data: null, error: body.error };
  try {
    return { data: JSON.parse(new TextDecoder().decode(body.bytes)), error: null };
  } catch {
    return {
      data: null,
      error: NextResponse.json({ error: "Malformed JSON request body." }, { status: 400 }),
    };
  }
}

export async function readTextBody(req: Request, maxBytes = 1024 * 1024) {
  const body = await readRequestBody(req, maxBytes);
  if (body.error) return { data: null, error: body.error };
  return { data: new TextDecoder().decode(body.bytes), error: null };
}

export async function parseMultipartFormData(
  req: Request,
  maxBytes: number
): Promise<{ data: FormData; error: null } | { data: null; error: NextResponse }> {
  const body = await readRequestBody(req, maxBytes);
  if (body.error) return { data: null, error: body.error };

  try {
    const bufferedRequest = new Request(req.url, {
      method: req.method,
      headers: req.headers,
      body: body.bytes.buffer.slice(
        body.bytes.byteOffset,
        body.bytes.byteOffset + body.bytes.byteLength
      ) as ArrayBuffer,
    });
    return { data: await bufferedRequest.formData(), error: null };
  } catch {
    return {
      data: null,
      error: NextResponse.json({ error: "Malformed multipart form data." }, { status: 400 }),
    };
  }
}

async function readRequestBody(
  req: Request,
  maxBytes: number
): Promise<{ bytes: Uint8Array; error: null } | { bytes: null; error: NextResponse }> {
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return {
      bytes: null,
      error: NextResponse.json({ error: "Request body is too large." }, { status: 413 }),
    };
  }

  if (!req.body) return { bytes: new Uint8Array(), error: null };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return {
          bytes: null,
          error: NextResponse.json({ error: "Request body is too large." }, { status: 413 }),
        };
      }
      chunks.push(value);
    }
  } catch {
    return {
      bytes: null,
      error: NextResponse.json({ error: "Could not read request body." }, { status: 400 }),
    };
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes, error: null };
}
