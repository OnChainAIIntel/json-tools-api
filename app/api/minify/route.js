export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, X-PAYMENT, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: cors }); }

  const input = body?.json;
  if (typeof input !== "string") {
    return NextResponse.json({ error: "Field 'json' must be a string" }, { status: 400, headers: cors });
  }

  let parsed;
  try { parsed = JSON.parse(input); }
  catch (e) { return NextResponse.json({ error: e?.message || "Invalid JSON" }, { status: 400, headers: cors }); }

  const minified = JSON.stringify(parsed);
  const origLen = input.length;
  const savings = origLen > 0 ? Math.round((1 - minified.length / origLen) * 10000) / 100 : 0;

  return NextResponse.json({ minified, savings_pct: savings }, { headers: cors });
}
