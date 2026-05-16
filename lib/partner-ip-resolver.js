// Marketplace-partner IP attribution.
//
// Ported from the PQS production API (prompt-optimization-engine) so this
// repo handles the dual-mode payment problem the same verified way:
//
//   - Standalone callers hit the origin directly and pay via x402.
//   - Marketplace partners (Orbis) forward subscriber traffic from their
//     own egress IPs with NO auth header attached. The partner collected
//     payment at its proxy layer and batch-settles to the seller off-band.
//     The per-call request is just a plain HTTP forward.
//
// We cannot trust a shared secret here — Orbis attaches none. Trust is
// established by source IP instead. middleware.js calls partnerForIp() on
// the inbound request; a match means "payment already handled upstream,
// skip the origin x402 paywall."
//
// Two attribution paths, checked in priority order inside partnerForIp:
//
//   1. X402_PARTNER_BYPASS_IPS — exact-match map of partner_name -> IP
//      string or array of IP strings. For partners with stable,
//      enumerable egress IPs.
//
//   2. X402_PARTNER_ORBIS_CIDRS — comma-separated CIDR list for Orbis.
//      Default 34.96.0.0/16 (Orbis's observed GCP us-east4 range). Orbis
//      rotates within this range, so CIDR matching catches new IPs as
//      they appear without an env edit. Tags as partner_id 'orbis'.
//
// Exact-match wins when both hit. Fail-safe: env unset/malformed yields
// no match for the exact path; the CIDR path keeps its default.
//
// Pure-JS only (no node:net) so the module is safe to import from edge
// middleware as well as the Node runtime.

// Inline IPv4 validator — no node:net dependency.
function isIPv4(ip) {
  if (typeof ip !== "string") return false;
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  return m.slice(1).every((o) => {
    const n = parseInt(o, 10);
    return n >= 0 && n <= 255;
  });
}

let _partnerIpMap = null;
let _orbisCidrs = null;

// Pure-JS IPv4 CIDR match. Returns false on any malformed input — the
// attribution path must never throw.
export function ipInCidr(ip, cidr) {
  if (!isIPv4(ip)) return false;
  if (typeof cidr !== "string" || !cidr.includes("/")) return false;
  const [range, bitsStr] = cidr.split("/");
  if (!range || !bitsStr) return false;
  if (!isIPv4(range)) return false;
  const bits = parseInt(bitsStr, 10);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  try {
    const toInt = (s) =>
      s.split(".").reduce((a, o) => (a << 8) + parseInt(o, 10), 0) >>> 0;
    const ipNum = toInt(ip);
    const rangeNum = toInt(range);
    // JS shifts are modulo 32, so `0xFFFFFFFF << 32` is identity, not 0.
    // Special-case /0 to give the all-match mask explicitly.
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (ipNum & mask) === (rangeNum & mask);
  } catch {
    return false;
  }
}

// Parse X402_PARTNER_ORBIS_CIDRS once per cold start. Comma-separated CIDR
// strings, whitespace-trimmed, empty entries discarded. Default
// 34.96.0.0/16 — Orbis's verified GCP us-east4 egress range.
export function loadOrbisCidrs() {
  if (_orbisCidrs !== null) return _orbisCidrs;
  const raw = process.env.X402_PARTNER_ORBIS_CIDRS;
  if (!raw) {
    _orbisCidrs = ["34.96.0.0/16"];
    return _orbisCidrs;
  }
  _orbisCidrs = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return _orbisCidrs;
}

// True when `ip` falls inside any configured Orbis CIDR.
export function isOrbisIp(ip) {
  return loadOrbisCidrs().some((c) => ipInCidr(ip, c));
}

// Parse X402_PARTNER_BYPASS_IPS once per cold start. Fail-safe: env unset
// or malformed yields {} (no match possible). Never throws.
export function loadPartnerIpMap() {
  if (_partnerIpMap !== null) return _partnerIpMap;
  const raw = process.env.X402_PARTNER_BYPASS_IPS;
  if (!raw) {
    _partnerIpMap = {};
    return _partnerIpMap;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const normalized = {};
      for (const [partner, val] of Object.entries(parsed)) {
        const list = Array.isArray(val) ? val : [val];
        normalized[partner] = list.map((ip) => String(ip).trim()).filter(Boolean);
      }
      _partnerIpMap = normalized;
    } else {
      console.error(JSON.stringify({
        event: "bypass_ip_registry_load",
        result: "failure",
        reason: "not_a_json_object",
      }));
      _partnerIpMap = {};
    }
  } catch (e) {
    console.error(JSON.stringify({
      event: "bypass_ip_registry_load",
      result: "failure",
      reason: "json_parse_error",
      detail: e?.message || String(e),
    }));
    _partnerIpMap = {};
  }
  return _partnerIpMap;
}

// On Vercel, the x-forwarded-for first hop is the originating client.
// x-real-ip is the fallback. Returns null when neither is present.
export function extractClientIp(req) {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0].trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip") || null;
}

// Returns the matched partner_name string, or null. Two-stage lookup:
//   1. exact-match against X402_PARTNER_BYPASS_IPS
//   2. CIDR-match against X402_PARTNER_ORBIS_CIDRS -> tag as 'orbis'
// Exact match wins when both hit.
export function partnerForIp(ip) {
  if (!ip) return null;
  const map = loadPartnerIpMap();
  for (const [partner, ips] of Object.entries(map)) {
    if (ips.includes(ip)) return partner;
  }
  if (isOrbisIp(ip)) return "orbis";
  return null;
}
