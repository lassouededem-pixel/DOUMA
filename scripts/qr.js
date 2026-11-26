// Writes out/qr.png and out/qr.svg encoding BASE_URL (and nothing else).
require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const path = require("node:path");
const QRCode = require("qrcode");

async function main() {
  const url = (process.env.BASE_URL || "").replace(/\/+$/, "") + "/";
  if (!/^https?:\/\/[^/?#]+\/$/.test(url)) throw new Error("Set BASE_URL to the site root, e.g. https://pay.example.com");
  if (!url.startsWith("https://")) console.warn("Warning: BASE_URL is not https. Use the production URL for the printed invoice.");

  const outDir = path.join(__dirname, "..", "out");
  fs.mkdirSync(outDir, { recursive: true });
  const options = { errorCorrectionLevel: "M", margin: 4 };
  await QRCode.toFile(path.join(outDir, "qr.png"), url, { ...options, width: 1024 });
  fs.writeFileSync(path.join(outDir, "qr.svg"), await QRCode.toString(url, { ...options, type: "svg" }));
  console.log(`QR code for ${url} written to out/qr.png and out/qr.svg`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
