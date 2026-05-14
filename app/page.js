export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 720, margin: "40px auto", padding: 20 }}>
      <h1>JSON Tools API</h1>
      <p>x402-monetized JSON utilities. $0.005 per call in USDC on Base or Solana.</p>
      <ul>
        <li><code>POST /api/validate</code> — validate JSON syntax</li>
        <li><code>POST /api/format</code> — pretty-print with configurable indent</li>
        <li><code>POST /api/minify</code> — strip whitespace, report savings</li>
        <li><code>POST /api/compare</code> — deep diff two JSON strings</li>
      </ul>
    </main>
  );
}
