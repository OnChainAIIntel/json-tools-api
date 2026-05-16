import { NextResponse } from "next/server";
import { useFacilitator } from "x402/verify";
import { decodePayment } from "x402/schemes";
import { extractClientIp, partnerForIp } from "./lib/partner-ip-resolver.js";

export const config = {
  runtime: "nodejs",
  matcher: ["/api/validate", "/api/format", "/api/minify", "/api/compare"],
};

const X402_VERSION = 1;

const PAY_TO_EVM = process.env.X402_PAY_TO_EVM || "";
const PAY_TO_SOL = process.env.X402_PAY_TO_SOL || "";

const FACILITATOR_URL = process.env.X402_FACILITATOR_URL || "https://facilitator.coinbase.com";

const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PRICE_ATOMIC = "5000";
const MAX_TIMEOUT_SECONDS = 300;

const ENDPOINTS = {
  "/api/validate": {
    description: "Validate JSON syntax. Returns valid:true or {valid:false, error, line, column}.",
    bodyFields: {
      json: { type: "string", required: true, description: "JSON string to validate" },
    },
  },
  "/api/format": {
    description: "Pretty-print JSON with configurable indent (0-10, default 2).",
    bodyFields: {
      json: { type: "string", required: true, description: "JSON string to format" },
      indent: { type: "number", required: false, description: "Indent spaces 0-10, default 2" },
    },
  },
  "/api/minify": {
    description: "Minify JSON to a compact string and report space savings as a percentage.",
    bodyFields: {
      json: { type: "string", required: true, description: "JSON string to minify" },
    },
  },
  "/api/compare": {
    description: "Deep-compare two JSON strings, returns equal flag and a list of typed diffs with dot-bracket paths.",
    bodyFields: {
      json1: { type: "string", required: true, description: "First JSON string" },
      json2: { type: "string", required: true, description: "Second JSON string" },
    },
  },
};

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "Content-Type, X-PAYMENT, Authorization",
};

const { verify, settle } = useFacilitator({ url: FACILITATOR_URL });

function buildAccepts(req, pathname) {
  const meta = ENDPOINTS[pathname];
  const resource = `${req.nextUrl.protocol}//${req.nextUrl.host}${pathname}`;
  const sharedOutputSchema = {
    input: {
      type: "http",
      method: "POST",
      discoverable: true,
      bodyType: "json",
      bodyFields: meta.bodyFields,
    },
  };
  const accepts = [];
  if (PAY_TO_EVM) {
    accepts.push({
      scheme: "exact",
      network: "base",
      maxAmountRequired: PRICE_ATOMIC,
      resource,
      description: meta.description,
      mimeType: "application/json",
      payTo: PAY_TO_EVM,
      maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
      asset: USDC_BASE,
      extra: { name: "USD Coin", version: "2" },
      outputSchema: sharedOutputSchema,
    });
  }
  if (PAY_TO_SOL) {
    accepts.push({
      scheme: "exact",
      network: "solana",
      maxAmountRequired: PRICE_ATOMIC,
      resource,
      description: meta.description,
      mimeType: "application/json",
      payTo: PAY_TO_SOL,
      maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
      asset: USDC_SOL,
      outputSchema: sharedOutputSchema,
    });
  }
  return accepts;
}

function challengeResponse(accepts, errorMessage) {
  const body = JSON.stringify({
    x402Version: X402_VERSION,
    error: errorMessage || "X-PAYMENT header is required",
    accepts,
  });
  const headers = new Headers({
    "content-type": "application/json",
    ...corsHeaders,
  });
  try {
    headers.set("payment-required", Buffer.from(body, "utf8").toString("base64"));
  } catch {}
  return new NextResponse(body, { status: 402, headers });
}

export async function middleware(req) {
  const pathname = req.nextUrl.pathname;
  if (!ENDPOINTS[pathname]) return NextResponse.next();

  if (req.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers: corsHeaders });
  }

  // Marketplace-partner bypass — see lib/partner-ip-resolver.js.
  //
  // A request forwarded by a trusted partner proxy (Orbis) arrives with no
  // x402 payment header: the partner collected payment at its own layer and
  // batch-settles to us off-band. Without this branch the request would hit
  // the origin x402 paywall below, get a 402, and the caller — who already
  // paid the partner — would be charged with nothing delivered.
  //
  // Trust is by source IP because Orbis attaches no auth header. A match
  // skips the origin paywall entirely. Direct (standalone) callers do not
  // match a partner IP and fall through to the standard x402 challenge,
  // paying the origin directly. This is the verified PQS dual-mode pattern.
  const partnerId = partnerForIp(extractClientIp(req));
  if (partnerId) {
    console.log(JSON.stringify({
      event: "partner_bypass",
      result: "success",
      partner: partnerId,
      pathname,
    }));
    const bypassed = NextResponse.next();
    bypassed.headers.set("x-x402-partner", partnerId);
    for (const [k, v] of Object.entries(corsHeaders)) bypassed.headers.set(k, v);
    return bypassed;
  }

  const accepts = buildAccepts(req, pathname);
  if (accepts.length === 0) {
    return new NextResponse(
      JSON.stringify({ error: "x402_payment_unavailable", detail: "No pay-to addresses configured" }),
      { status: 503, headers: { "content-type": "application/json", ...corsHeaders } },
    );
  }

  const paymentHeader = req.headers.get("X-PAYMENT") || req.headers.get("x-payment");
  if (!paymentHeader) {
    return challengeResponse(accepts);
  }

  let payload;
  try {
    payload = decodePayment(paymentHeader);
    payload.x402Version = X402_VERSION;
  } catch {
    return challengeResponse(accepts, "invalid_payment");
  }

  const requirements = accepts.find(
    (a) => a.scheme === payload.scheme && a.network === payload.network,
  );
  if (!requirements) {
    return challengeResponse(accepts, "no_matching_requirements");
  }

  let verifyRes;
  try {
    verifyRes = await verify(payload, requirements);
  } catch (e) {
    return challengeResponse(accepts, `verify_error: ${e?.message || "unknown"}`);
  }
  if (!verifyRes?.isValid) {
    return challengeResponse(accepts, verifyRes?.invalidReason || "invalid_payment");
  }

  const response = NextResponse.next();
  response.headers.set("x-x402-payer", verifyRes?.payer || "");
  response.headers.set("x-x402-network", payload.network);

  let settleRes;
  try {
    settleRes = await settle(payload, requirements);
  } catch (e) {
    return challengeResponse(accepts, `settle_error: ${e?.message || "unknown"}`);
  }
  if (!settleRes?.success) {
    return challengeResponse(accepts, settleRes?.errorReason || "settle_failed");
  }

  const settleHeaderValue = Buffer.from(
    JSON.stringify({
      success: true,
      transaction: settleRes.transaction,
      network: settleRes.network,
      payer: settleRes.payer,
    }),
    "utf8",
  ).toString("base64");
  response.headers.set("x-payment-response", settleHeaderValue);
  for (const [k, v] of Object.entries(corsHeaders)) response.headers.set(k, v);
  return response;
}
