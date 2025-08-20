"use strict";

/**
 * Birthday sender (single-file)
 * - Render gambar dengan overlay teks (sharp + SVG)
 * - Upload ke WhatsApp Cloud API (media)
 * - Kirim template dengan header:image + body parameter (nama)
 */

require("dotenv").config();
const axios = require("axios");
const FormData = require("form-data");
const fs = require("fs");
const path = require("path");
const os = require("os");
const mime = require("mime-types");
const sharp = require("sharp");
const fsp = require("fs/promises");

const POPPINS_CACHE = {};

const {
  SIMPEG_URL,
  SIMPEG_AUTHORIZATION,
  SIMPEG_AUTH,

  WABA_ID,
  WABA_TOKEN,

  TEMPLATE_NAME = "v0_birthday",
  TEMPLATE_LANGUAGE = "id",

  TEMPLATE_BASE_IMAGE_PATH = "image.jpg",

  TEST_NAME = "Test",
  TEST_UNIT,
  TEST_DOB,
  TEST_TO,

  TEXT_COLOR_PRIMARY = "#FFFFFF",
  TEXT_COLOR_SECONDARY = "#F4C542",
} = process.env;

if (!WABA_ID || !WABA_TOKEN) {
  console.error("❌ Harus set WABA_ID dan WABA_TOKEN di .env");
  process.exit(1);
}
const WA_BASE = `https://graph.facebook.com/v23.0/${WABA_ID}`;

// ========== Utils ==========
function normalizePhone(no) {
  if (!no) return "";
  let s = String(no).trim().replace(/[^\d]/g, "");
  if (s.startsWith("0")) return "62" + s.slice(1);
  if (s.startsWith("8")) return "62" + s;
  return s;
}

function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function wrapLines(text, maxChars) {
  if (!text) return [""];
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let cur = [];
  for (const w of words) {
    if ((cur.join(" ") + " " + w).trim().length > maxChars) {
      if (cur.length) lines.push(cur.join(" "));
      cur = [w];
    } else {
      cur.push(w);
    }
  }
  if (cur.length) lines.push(cur.join(" "));
  return lines;
}

// ========== Fonts via @fontsource ==========
async function loadFontBase64(fontPath) {
  if (POPPINS_CACHE[fontPath]) return POPPINS_CACHE[fontPath];
  const abs = require.resolve(fontPath);
  const buf = await fsp.readFile(abs);
  const b64 = buf.toString("base64");
  POPPINS_CACHE[fontPath] = b64;
  return b64;
}

async function getPoppinsBase64() {
  try {
    const regular = await loadFontBase64("@fontsource/poppins/files/poppins-latin-400-normal.woff2");
    const semibold = await loadFontBase64("@fontsource/poppins/files/poppins-latin-600-normal.woff2");
    const bold = await loadFontBase64("@fontsource/poppins/files/poppins-latin-700-normal.woff2");
    return { regular, semibold, bold };
  } catch (e) {
    console.warn("⚠️ Gagal memuat @fontsource/poppins, fallback ke font sistem:", String(e));
    return { regular: null, semibold: null, bold: null };
  }
}

// ========== SVG Builder (ASYNC!) ==========
async function svgTextBlocks({ name, unit, dob, width, height }) {
  const { regular, semibold, bold } = await getPoppinsBase64();

  const NAME_X = Math.round(width * 0.20);
  const UNIT_X = NAME_X;
  const DOB_X  = NAME_X;

  // Titik dasar Nama + jarak antar blok (DOB dulu, lalu Unit)
  const NAME_Y_BASE = Math.round(height * 0.51);
  const GAP_DOB  = Math.round(height * 0.045);
  const GAP_UNIT = Math.round(height * 0.05);

  const NAME_Y = NAME_Y_BASE;
  const DOB_Y  = NAME_Y + GAP_DOB;     // DOB dulu
  const UNIT_Y = DOB_Y + GAP_UNIT;     // lalu Unit

  // Ukuran font proporsional tinggi gambar
  const NAME_SIZE = Math.round(height * 0.050);
  const DOB_SIZE  = Math.round(height * 0.030);
  const UNIT_SIZE = Math.round(height * 0.030);

  const NAME_LINE_H = Math.round(NAME_SIZE * 1.15);
  const UNIT_LINE_H = Math.round(UNIT_SIZE * 1.25);

  const nameLines = wrapLines(name, 22);
  const unitLines = wrapLines(unit, 34);

  const tspans = (lines, x, lh) =>
    lines.map((t, i) => `<tspan x="${x}" dy="${i ? lh : 0}">${escapeXml(t)}</tspan>`).join("");

  // @font-face di-embed hanya jika base64 tersedia
  const fontFaces = `
    ${regular ? `
    @font-face {
      font-family: 'Poppins';
      font-style: normal;
      font-weight: 400;
      src: url('data:font/woff2;base64,${regular}') format('woff2');
    }` : ""}
    ${semibold ? `
    @font-face {
      font-family: 'Poppins';
      font-style: normal;
      font-weight: 600;
      src: url('data:font/woff2;base64,${semibold}') format('woff2');
    }` : ""}
    ${bold ? `
    @font-face {
      font-family: 'Poppins';
      font-style: normal;
      font-weight: 700;
      src: url('data:font/woff2;base64,${bold}') format('woff2');
    }` : ""}
  `;

  return `
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <style>
    ${fontFaces}
    .name { font: 700 ${NAME_SIZE}px 'Poppins', system-ui, Arial, sans-serif; fill: ${TEXT_COLOR_PRIMARY}; }
    .dob  { font: 600 ${DOB_SIZE}px  'Poppins', system-ui, Arial, sans-serif; fill: ${TEXT_COLOR_SECONDARY}; }
    .unit { font: 600 ${UNIT_SIZE}px 'Poppins', system-ui, Arial, sans-serif; fill: ${TEXT_COLOR_SECONDARY}; }
  </style>

  <!-- Nama -->
  <text class="name shadow" x="${NAME_X}" y="${NAME_Y}">
    ${tspans(nameLines, NAME_X, NAME_LINE_H)}
  </text>

  <!-- Tanggal Lahir -->
  <text class="dob shadow" x="${DOB_X}" y="${DOB_Y}">${escapeXml(dob)}</text>

  <!-- Satuan Kerja -->
  <text class="unit shadow" x="${UNIT_X}" y="${UNIT_Y}">
    ${tspans(unitLines, UNIT_X, UNIT_LINE_H)}
  </text>
</svg>`;
}

// ========== Render Image ==========
async function renderBirthdayImage({ basePath, name, dob, unit }) {
  const abs = path.resolve(basePath);
  if (!fs.existsSync(abs)) throw new Error(`Base image tidak ditemukan: ${abs}`);

  const base = sharp(abs);
  const meta = await base.metadata();
  const width = meta.width || 1080;
  const height = meta.height || 1080;

  // ❗ PENTING: svgTextBlocks adalah async → WAJIB await
  const svgStr = await svgTextBlocks({ name, dob, unit, width, height });
  const svgBuf = Buffer.from(svgStr);

  const outFile = path.join(os.tmpdir(), `birthday_${Date.now()}.jpg`);
  await base
    .composite([{ input: svgBuf, top: 0, left: 0 }])
    .jpeg({ quality: 90 })
    .toFile(outFile);

  return outFile;
}

// ========== WA Cloud API ==========
async function uploadMedia(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`File tidak ditemukan: ${abs}`);

  const contentType = mime.lookup(abs) || "image/jpeg";
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", contentType);
  form.append("file", fs.createReadStream(abs));

  const { data } = await axios.post(`${WA_BASE}/media`, form, {
    headers: { Authorization: `Bearer ${WABA_TOKEN}`, ...form.getHeaders() },
    timeout: 60_000,
  });
  if (!data?.id) throw new Error(`Upload gagal: ${JSON.stringify(data)}`);
  return data.id;
}

async function sendTemplate(to, name, imageRef) {
  const payload = {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: TEMPLATE_NAME,
      language: { code: TEMPLATE_LANGUAGE },
      components: [
        { type: "header", parameters: [{ type: "image", image: imageRef }] },
        { type: "body", parameters: [{ type: "text", text: name }] }, // {{1}} = nama
      ],
    },
  };

  const { data } = await axios.post(`${WA_BASE}/messages`, payload, {
    headers: { Authorization: `Bearer ${WABA_TOKEN}` },
    timeout: 30_000,
  });
  return data;
}

// ========== SIMPEG fetch ==========
async function getTodayBirthdayEmployees() {
  if (!SIMPEG_URL) return [];
  try {
    const { data } = await axios.get(SIMPEG_URL, {
      headers: { Authorization: SIMPEG_AUTHORIZATION, Auth: SIMPEG_AUTH },
      timeout: 30_000,
    });
    return Array.isArray(data?.data) ? data.data : [];
  } catch (e) {
    console.error("❌ Gagal ambil SIMPEG:", e?.response?.data || String(e));
    return [];
  }
}

// ========== Glue (render + upload) ==========
async function buildAndUploadImage({ name, unit, dob }) {
  const outFile = await renderBirthdayImage({
    basePath: TEMPLATE_BASE_IMAGE_PATH,
    name,
    unit,
    dob,
  });
  const mediaId = await uploadMedia(outFile);
  return { id: mediaId };
}

// ========== MAIN ==========
(async () => {
  // MODE TEST: kirim ke 1 nomor
  if (TEST_TO) {
    const phone = normalizePhone(TEST_TO);
    const imageRef = await buildAndUploadImage({
      name: TEST_NAME || "Test",
      unit: TEST_UNIT || "Satuan Kerja Contoh",
      dob:  TEST_DOB  || "01 Januari 2000",
    });
    await sendTemplate(phone, TEST_NAME || "Test", imageRef);
    console.log(`✅ Terkirim (test) ke ${TEST_NAME} (${phone})`);
    return;
  }

  // MODE PRODUKSI: massal dari SIMPEG
  const employees = await getTodayBirthdayEmployees();
  if (!employees.length) {
    console.log("ℹ️ Tidak ada pegawai ulang tahun hari ini.");
    return;
  }

  console.log(`📋 Total pegawai ulang tahun hari ini: ${employees.length}`);
  for (const emp of employees) {
    const name = emp?.namaPegawai || "Tanpa Nama";
    const phone = normalizePhone(emp?.noHp);
    if (!phone) {
      console.warn(`⚠️ Lewati ${name}: noHp kosong/invalid`);
      continue;
    }

    const unit = emp?.unorIndukNama
      ? `${emp.unorNama || ""} – ${emp.unorIndukNama || ""}`
      : (emp?.unorNama || "");
    const dob = emp?.tglLahir || "";

    try {
      const imageRef = await buildAndUploadImage({ name, unit, dob });
      await sendTemplate(phone, name, imageRef);
      console.log(`✅ ${name} (${phone})`);
    } catch (e) {
      console.error(`❌ ${name} (${phone}):`, e?.response?.data || String(e));
    }
  }
})().catch((e) => {
  console.error("❌ Fatal:", e?.response?.data || String(e));
  process.exit(1);
});
