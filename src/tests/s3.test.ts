import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyS3Connection } from "@/lib/s3";

const config = {
  endpoint: "https://objects.example.com",
  region: "auto",
  bucket: "private-documents",
  accessKeyId: "test-key",
  secretAccessKey: "test-secret",
};

afterEach(() => vi.unstubAllGlobals());

describe("S3 access probe", () => {
  it("writes, reads, verifies, and deletes a random temporary object", async () => {
    let saved = new Uint8Array();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === "PUT") {
        saved = new Uint8Array(init.body as Uint8Array);
        return { ok: true, status: 200 };
      }
      if (init.method === "GET") return { ok: true, arrayBuffer: async () => saved.buffer };
      return { ok: true, status: 204 };
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyS3Connection(config)).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(["PUT", "GET", "DELETE"]);
  });

  it("deletes its temporary object when read verification fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new Uint8Array(31).buffer })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyS3Connection(config)).rejects.toThrow("Cloud S3 read verification failed.");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect((fetchMock.mock.calls[2][1] as RequestInit).method).toBe("DELETE");
  });
});
