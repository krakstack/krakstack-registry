// Exercise the real SDK and presigner against an isolated HTTP fixture.
export const testS3Config = {
  bucketName: "assets",
  endpoint: "https://storage.example.test",
  region: "auto",
  accessKeyId: "test-key",
  secretAccessKey: "test-secret",
};

export const makeTestS3 = () => {
  const objects = new Map<string, ArrayBuffer>();
  const aborted = new Set<string>();
  const failDelete = new Set<string>();
  const failedDeletes = new Set<string>();
  const serve = async (request: Request) => {
    const url = new URL(request.url);
    if (
      url.origin !== testS3Config.endpoint ||
      !url.pathname.startsWith("/assets/")
    )
      throw new Error("Unexpected storage endpoint");
    if (
      !request.headers.has("authorization") &&
      !url.searchParams.has("X-Amz-Signature")
    )
      throw new Error("Unsigned storage request");
    const key = url.pathname;
    if (request.method === "POST" && url.searchParams.has("uploads"))
      return new Response(
        "<InitiateMultipartUploadResult><UploadId>fixture-id</UploadId></InitiateMultipartUploadResult>",
        { headers: { "content-type": "application/xml" } },
      );
    if (request.method === "PUT") {
      objects.set(key, await request.arrayBuffer());
      return new Response(null, { status: 200 });
    }
    if (request.method === "DELETE") {
      if (url.searchParams.has("uploadId")) {
        aborted.add(key);
        return new Response(null, { status: 204 });
      }
      if (failDelete.has(key)) {
        failedDeletes.add(key);
        return new Response("<Error><Code>AccessDenied</Code></Error>", {
          status: 403,
          headers: { "content-type": "application/xml" },
        });
      }
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const bytes = objects.get(key);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(request.method === "HEAD" ? null : bytes);
  };
  const fetchS3 = Object.assign(
    (...[input, init]: Parameters<typeof fetch>) =>
      serve(new Request(input, init)),
    { preconnect: () => {} },
  );
  return { objects, fetchS3, aborted, failDelete, failedDeletes };
};
