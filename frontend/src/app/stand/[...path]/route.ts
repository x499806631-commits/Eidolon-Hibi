// Streams /stand/* to the local nginx stand server over the same :3000 entry port,
// so mobile companions only need one reachable port for chat, calls, and Spine stands.

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
} as const;

function standBaseUrl(): string {
  return (process.env.STAND_INTERNAL_URL ?? "http://stand:80").replace(/\/+$/, "");
}

async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const { path } = await params;
  const { search } = new URL(request.url);
  const url = `${standBaseUrl()}/${path.map(encodeURIComponent).join("/")}${search}`;
  const headers = new Headers();
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch) headers.set("if-none-match", ifNoneMatch);

  let res: Response;
  try {
    res = await fetch(url, {
      method: request.method,
      headers,
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return new Response(JSON.stringify({ detail: "立绘素材服务不可达" }), {
      status: 502,
      headers: { "content-type": "application/json", ...CORS_HEADERS },
    });
  }

  const out = new Headers(CORS_HEADERS);
  for (const name of ["content-type", "cache-control", "etag", "content-length"]) {
    const value = res.headers.get(name);
    if (value) out.set(name, value);
  }
  if (res.headers.has("content-encoding")) out.delete("content-length");
  return new Response(res.status === 204 || res.status === 304 || request.method === "HEAD" ? null : res.body, {
    status: res.status,
    headers: out,
  });
}

export const dynamic = "force-dynamic";
export { forward as GET, forward as HEAD, forward as OPTIONS };
