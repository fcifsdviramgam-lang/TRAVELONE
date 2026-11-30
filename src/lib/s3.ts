import crypto from "crypto";
import { timingSafeEqual } from "crypto";

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function getS3Config(): S3Config | null {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  const bucket = process.env.S3_BUCKET?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return {
    endpoint: endpoint.replace(/\/$/, ""),
    region: process.env.S3_REGION?.trim() || "auto",
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function buildSignedS3Request(params: {
  config: S3Config;
  method: "PUT" | "GET" | "DELETE";
  key: string;
  body?: Buffer;
  contentType?: string;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const { config, method, key } = params;
  const body = params.body ?? Buffer.alloc(0);
  const now = params.now ?? new Date();

  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const safeKey = key.replace(/^\//, "");
  const urlObj = new URL(`${config.endpoint}/${config.bucket}/${encodeURIComponent(safeKey)}`);
  const host = urlObj.host;
  const canonicalUri = urlObj.pathname;
  const payloadHash = sha256(body);

  const canonicalHeadersList: [string, string][] = [
    ["host", host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (params.contentType) {
    canonicalHeadersList.push(["content-type", params.contentType]);
  }
  canonicalHeadersList.sort(([a], [b]) => a.localeCompare(b));

  const canonicalHeaders =
    canonicalHeadersList.map(([k, v]) => `${k}:${v}`).join("\n") + "\n";
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(";");

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256(canonicalRequest),
  ].join("\n");

  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: authorization,
  };
  if (params.contentType) {
    headers["Content-Type"] = params.contentType;
  }

  return { url: urlObj.toString(), headers };
}

export async function s3PutObject(
  config: S3Config,
  key: string,
  body: Buffer,
  contentType: string
): Promise<void> {
  const { url, headers } = buildSignedS3Request({
    config,
    method: "PUT",
    key,
    body,
    contentType,
  });
  const res = await fetch(url, { method: "PUT", headers, body: new Uint8Array(body) });
  if (!res.ok) {
    throw new Error(`Cloud S3 upload failed (${res.status})`);
  }
}

export async function s3GetObject(config: S3Config, key: string): Promise<Buffer> {
  const { url, headers } = buildSignedS3Request({ config, method: "GET", key });
  const res = await fetch(url, { method: "GET", headers });
  if (!res.ok) {
    throw new Error(`Cloud S3 read failed (${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function s3DeleteObject(config: S3Config, key: string): Promise<void> {
  const { url, headers } = buildSignedS3Request({ config, method: "DELETE", key });
  const res = await fetch(url, { method: "DELETE", headers });
  // Treat an already-absent object as deleted, but surface network/provider
  // failures so document cleanup cannot silently leave private files behind.
  if (!res.ok && res.status !== 404) {
    throw new Error(`Cloud S3 delete failed (${res.status})`);
  }
}

/** Performs a private, short-lived write/read/delete check without user data. */
export async function verifyS3Connection(config: S3Config): Promise<void> {
  const key = `travelone-health/${crypto.randomUUID()}.txt`;
  const payload = crypto.randomBytes(32);
  let cleanupNeeded = true;
  try {
    await s3PutObject(config, key, payload, "text/plain");
    const readBack = await s3GetObject(config, key);
    if (readBack.length !== payload.length || !timingSafeEqual(readBack, payload)) {
      throw new Error("Cloud S3 read verification failed.");
    }
    await s3DeleteObject(config, key);
    cleanupNeeded = false;
  } finally {
    if (cleanupNeeded) await s3DeleteObject(config, key);
  }
}
