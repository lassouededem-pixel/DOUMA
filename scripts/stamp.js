// Adds the payment QR code and a caption to assets/invoice.pdf -> out/invoice-with-qr.pdf.
// Nothing existing on the page is changed: we only draw on top, in an empty area.
require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const path = require("node:path");
const QRCode = require("qrcode");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

// Placement, in PDF points (1 pt = 1/72 inch; this invoice is US Letter, 612 x 792), measured from the
// bottom-right corner of the page. Adjust if the QR overlaps something on the invoice.
const QR_SIZE = 84; // about 3 cm, scans well when printed
const RIGHT = 89; // QR right edge lines up with the totals box (x = 523 pt)
const BOTTOM = 170; // QR top level with the stamp, well above the footer band (starts at y = 657 pt from top)
const PAGE = -1; // page to stamp: -1 = last page, 0 = first page

const INPUT = path.join(__dirname, "..", "assets", "invoice.pdf");
const OUTPUT = path.join(__dirname, "..", "out", "invoice-with-qr.pdf");

async function main() {
  const url = (process.env.BASE_URL || "").replace(/\/+$/, "") + "/";
  if (!/^https?:\/\/[^/?#]+\/$/.test(url)) throw new Error("Set BASE_URL to the site root, e.g. https://pay.example.com");
  if (!url.startsWith("https://")) console.warn("Warning: BASE_URL is not https. Use the production URL for the printed invoice.");
  if (!fs.existsSync(INPUT)) throw new Error("Put the original invoice at assets/invoice.pdf");

  const pdf = await PDFDocument.load(fs.readFileSync(INPUT), { updateMetadata: false });
  const pages = pdf.getPages();
  const page = pages[PAGE < 0 ? pages.length + PAGE : PAGE];
  const { width } = page.getSize();

  const png = await QRCode.toBuffer(url, { errorCorrectionLevel: "M", margin: 0, width: 600 });
  const qr = await pdf.embedPng(png);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);

  const title = "Pay online";
  const link = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const centerX = width - RIGHT - QR_SIZE / 2;
  const linkY = BOTTOM;
  const titleY = linkY + 10;
  const qrY = titleY + 12;
  const ink = rgb(0.1, 0.1, 0.1);

  // White quiet zone behind the code so it scans even if the background is not pure white.
  const pad = 6;
  page.drawRectangle({ x: centerX - QR_SIZE / 2 - pad, y: qrY - pad, width: QR_SIZE + 2 * pad, height: QR_SIZE + 2 * pad, color: rgb(1, 1, 1) });
  page.drawImage(qr, { x: centerX - QR_SIZE / 2, y: qrY, width: QR_SIZE, height: QR_SIZE });
  page.drawText(title, { x: centerX - bold.widthOfTextAtSize(title, 9) / 2, y: titleY, size: 9, font: bold, color: ink });
  page.drawText(link, { x: centerX - regular.widthOfTextAtSize(link, 7.5) / 2, y: linkY, size: 7.5, font: regular, color: ink });

  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, await pdf.save());
  console.log(`Stamped invoice written to out/invoice-with-qr.pdf (QR for ${url})`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
