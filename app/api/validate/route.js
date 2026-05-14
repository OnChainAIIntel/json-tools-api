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

function parseLineCol(msg) {
  if (typeof msg !== "string") return { line: null, column: null };
  const lc = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  if (lc) return { line: Number(lc[1]), column: Number(lc[2]) };
  const pos = msg.match(/position\s+(\d+)/i);
  if (pos) return { line: null, column: Number(pos[1]) };
  return { line: null, column: null };
}

export async function POST(req) {
  let body;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: cors }); }

  const input = body?.json;
  if (typeof input !== "string") {
    return NextResponse.json({ error: "Field 'json' must be a string" }, { status: 400, headers: cors });
  }

  try {
    JSON.parse(input);
    return NextResponse.json({ valid: true }, { headers: cors });
  } catch (e) {
    const { line, column } = parseLineCol(e?.message);
    return NextResponse.json(
      { valid: false, error: e?.message || "Invalid JSON", line, column },
      { headers: cors },
    );
  }
}
