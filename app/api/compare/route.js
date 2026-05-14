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

const MAX_DIFFS = 1000;

function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
function isArr(v) { return Array.isArray(v); }

function joinPath(base, key, isIndex) {
  if (isIndex) return `${base}[${key}]`;
  if (!base) return String(key);
  return `${base}.${key}`;
}

function diff(a, b, path, out) {
  if (out.length >= MAX_DIFFS) return;
  if (a === b) return;
  if (typeof a !== typeof b || isArr(a) !== isArr(b) || (a === null) !== (b === null)) {
    out.push({ path: path || "$", type: "changed", value1: a, value2: b });
    return;
  }
  if (isArr(a) && isArr(b)) {
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      if (out.length >= MAX_DIFFS) return;
      const p = joinPath(path, i, true);
      if (i >= a.length) out.push({ path: p, type: "added", value1: undefined, value2: b[i] });
      else if (i >= b.length) out.push({ path: p, type: "removed", value1: a[i], value2: undefined });
      else diff(a[i], b[i], p, out);
    }
    return;
  }
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (out.length >= MAX_DIFFS) return;
      const p = joinPath(path, k, false);
      if (!(k in a)) out.push({ path: p, type: "added", value1: undefined, value2: b[k] });
      else if (!(k in b)) out.push({ path: p, type: "removed", value1: a[k], value2: undefined });
      else diff(a[k], b[k], p, out);
    }
    return;
  }
  out.push({ path: path || "$", type: "changed", value1: a, value2: b });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid request body" }, { status: 400, headers: cors }); }

  const j1 = body?.json1, j2 = body?.json2;
  if (typeof j1 !== "string" || typeof j2 !== "string") {
    return NextResponse.json({ error: "Fields 'json1' and 'json2' must be strings" }, { status: 400, headers: cors });
  }

  let p1, p2;
  try { p1 = JSON.parse(j1); }
  catch (e) { return NextResponse.json({ error: `json1 invalid: ${e?.message || "parse error"}` }, { status: 400, headers: cors }); }
  try { p2 = JSON.parse(j2); }
  catch (e) { return NextResponse.json({ error: `json2 invalid: ${e?.message || "parse error"}` }, { status: 400, headers: cors }); }

  const diffs = [];
  diff(p1, p2, "", diffs);
  return NextResponse.json({ equal: diffs.length === 0, diffs }, { headers: cors });
}
