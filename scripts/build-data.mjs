import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DOCS_DIR = path.join(ROOT_DIR, "docs");
const DATA_DIR = path.join(DOCS_DIR, "data");

const META_TAX_MULTIPLIER = 1.1385;
const GOOGLE_TAX_MULTIPLIER = 1;

const SHEETS = {
  metaAds: {
    id: "1-EE1jMwW3-p1Peq9gVMoydSVSpSXM0UHeCpjOZlI2No",
    sheet: "Queries | Meta-Ads 📢",
    source: "meta"
  },
  googleAds: {
    id: "1-EE1jMwW3-p1Peq9gVMoydSVSpSXM0UHeCpjOZlI2No",
    sheet: "Queries | YouTube-Ads 📢",
    source: "google"
  },
  leads: {
    id: "1nZjONwwL9HGSw2lXjfLjIjEMCzsuS9gykYpp20SKfP0",
    sheet: "Leads"
  }
};

const now = new Date();
const buildVersion = now.toISOString().replace(/[-:.TZ]/g, "");

const headerAliases = {
  date: ["day", "date", "data", "created at", "created_at", "lead date", "lead_date"],
  campaign: ["campaign name", "campaign", "campanha", "utm campaign", "utm_campaign"],
  adSet: [
    "ad set name",
    "ad group name",
    "adset",
    "ad set",
    "conjunto",
    "conjunto de anuncios",
    "conjunto de anúncios",
    "ad group",
    "utm term",
    "utm_term"
  ],
  ad: [
    "ad name",
    "ad",
    "anuncio",
    "anúncio",
    "creative",
    "criativo",
    "utm content",
    "utm_content"
  ],
  spend: ["amount spent", "cost (spend)", "spend", "gasto", "valor gasto", "investment", "investimento"],
  impressions: ["impressions", "impressoes", "impressões"],
  clicks: ["link clicks", "clicks", "cliques"],
  pageViews: [
    "landing page views",
    "page views",
    "pages / session",
    "lpv",
    "visualizacoes da pagina",
    "visualizações da página"
  ],
  source: ["utm source", "utm_source", "source", "origem", "canal"],
  landingUrl: ["url", "page", "landing page", "lp", "link", "website", "website url"],
  email: ["email", "e-mail"],
  leadId: ["id", "lead id", "lead_id", "uuid"]
};

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[|/()[\]{}]+/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugText(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeHeadersUnique(headers) {
  const counts = new Map();

  return headers.map((header, index) => {
    const raw = String(header ?? "").trim();
    const base = raw || `column_${index + 1}`;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}__${seen + 1}`;
  });
}

function parseCsv(csvText) {
  const rows = [];
  let current = "";
  let row = [];
  let insideQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const char = csvText[index];
    const nextChar = csvText[index + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        current += '"';
        index += 1;
      } else {
        insideQuotes = !insideQuotes;
      }
      continue;
    }

    if (char === "," && !insideQuotes) {
      row.push(current);
      current = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !insideQuotes) {
      if (char === "\r" && nextChar === "\n") {
        index += 1;
      }
      row.push(current);
      rows.push(row);
      row = [];
      current = "";
      continue;
    }

    current += char;
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current);
    rows.push(row);
  }

  if (rows.length === 0) {
    return [];
  }

  const headers = makeHeadersUnique(rows[0]);

  return rows
    .slice(1)
    .filter((cells) => cells.some((cell) => String(cell ?? "").trim() !== ""))
    .map((cells) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = cells[index] ?? "";
      });
      return record;
    });
}

function toNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const normalized = String(value ?? "")
    .replace(/\s/g, "")
    .replace(/R\$/gi, "")
    .replace(/\./g, "")
    .replace(/,/g, ".")
    .replace(/[^0-9.-]/g, "");

  const numericValue = Number.parseFloat(normalized);
  return Number.isFinite(numericValue) ? numericValue : 0;
}

function parseDate(value) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return null;
  }

  const cleaned = raw.split(" ")[0];
  const isoMatch = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  const brMatch = cleaned.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  const looseDate = new Date(raw);
  if (Number.isNaN(looseDate.getTime())) {
    return null;
  }

  return looseDate.toISOString().slice(0, 10);
}

function safeDivide(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : 0;
}

function uniqueBy(values) {
  return [...new Set(values.filter(Boolean))];
}

function pickField(row, aliases) {
  const entry = Object.entries(row).find(([header]) => aliases.includes(normalizeText(header)));
  return entry?.[1] ?? "";
}

function inferSource(...values) {
  const merged = normalizeText(values.filter(Boolean).join(" "));
  if (!merged) {
    return "";
  }

  if (/\b(youtube|google|yt|gads)\b/.test(merged)) {
    return "google";
  }

  if (/\b(meta|facebook|instagram|fb|ig)\b/.test(merged)) {
    return "meta";
  }

  return "";
}

function collectParamsFromValue(value) {
  const params = {};
  const raw = String(value ?? "").trim();

  if (!raw) {
    return params;
  }

  try {
    const url = new URL(raw);
    for (const [key, entryValue] of url.searchParams.entries()) {
      params[key.toLowerCase()] = entryValue;
    }
  } catch {
    const matches = raw.matchAll(/(?:[?&#]|^)(utm_[^=&]+|campaign|adset|ad_name|creative|source)=([^&#]+)/gi);
    for (const match of matches) {
      params[match[1].toLowerCase()] = decodeURIComponent(match[2].replace(/\+/g, " "));
    }
  }

  return params;
}

function extractRowParams(row) {
  const params = {};

  for (const value of Object.values(row)) {
    Object.assign(params, collectParamsFromValue(value));
  }

  return params;
}

function recordKey(source, campaign, adSet, ad) {
  return [source || "unknown", slugText(campaign), slugText(adSet), slugText(ad)].join("|");
}

function parseAdsRows(rows, source) {
  return rows
    .map((row) => {
      const date = parseDate(pickField(row, headerAliases.date));
      const campaign = pickField(row, headerAliases.campaign).trim();
      const adSet = pickField(row, headerAliases.adSet).trim();
      const ad = pickField(row, headerAliases.ad).trim();
      const spend = toNumber(pickField(row, headerAliases.spend));
      const impressions = toNumber(pickField(row, headerAliases.impressions));
      const clicks = toNumber(pickField(row, headerAliases.clicks));
      const pageViews = toNumber(pickField(row, headerAliases.pageViews));
      const taxMultiplier = source === "meta" ? META_TAX_MULTIPLIER : GOOGLE_TAX_MULTIPLIER;

      if (!date || !campaign || !ad) {
        return null;
      }

      return {
        date,
        source,
        campaign,
        adSet,
        ad,
        spendRaw: Number(spend.toFixed(2)),
        spendTaxed: Number((spend * taxMultiplier).toFixed(2)),
        impressions,
        clicks,
        pageViews,
        key: recordKey(source, campaign, adSet, ad)
      };
    })
    .filter(Boolean);
}

function parseLeadRows(rows) {
  return rows
    .map((row, index) => {
      const params = extractRowParams(row);
      const date = parseDate(pickField(row, headerAliases.date) || row.Timestamp || row.timestamp || row.Data || row.data);
      const campaign = (pickField(row, headerAliases.campaign) || params.utm_campaign || params.campaign || "").trim();
      const adSet = (pickField(row, headerAliases.adSet) || params.utm_term || params.adset || "").trim();
      const ad = (pickField(row, headerAliases.ad) || params.utm_content || params.ad_name || params.creative || "").trim();
      const sourceField = (pickField(row, headerAliases.source) || params.utm_source || params.source || "").trim();
      const source = inferSource(sourceField, campaign, adSet, ad);
      const email = pickField(row, headerAliases.email).trim();
      const leadId = pickField(row, headerAliases.leadId).trim() || email || `lead-${index + 1}`;
      const isTraffic = (source === "meta" || source === "google") && Boolean(campaign || adSet || ad);

      if (!date) {
        return null;
      }

      return {
        date,
        source,
        campaign,
        adSet,
        ad,
        isTraffic,
        leadId,
        key: recordKey(source, campaign, adSet, ad)
      };
    })
    .filter(Boolean);
}

async function fetchSheetCsv(sheetConfig) {
  const query = new URLSearchParams({
    tqx: "out:csv",
    sheet: sheetConfig.sheet
  });

  const url = `https://docs.google.com/spreadsheets/d/${sheetConfig.id}/gviz/tq?${query.toString()}`;
  const response = await fetch(url, {
    headers: {
      "cache-control": "no-cache"
    }
  });
  const body = await response.text();

  if (!response.ok) {
    throw new Error(`Falha ao buscar ${sheetConfig.sheet}: HTTP ${response.status}`);
  }

  if (body.trimStart().startsWith("<!DOCTYPE html>")) {
    throw new Error(`A planilha ${sheetConfig.sheet} não está pública para leitura anônima.`);
  }

  return body;
}

async function writeJson(filename, payload) {
  await fs.writeFile(path.join(DATA_DIR, filename), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function summarizeWarnings(warnings) {
  return warnings.map((warning) => ({
    area: warning.area,
    message: warning.message
  }));
}

async function removeOldDataFiles() {
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true });
  const filesToDelete = entries
    .filter((entry) => entry.isFile() && /^dashboard-data-\d+\.json$/.test(entry.name))
    .map((entry) => fs.unlink(path.join(DATA_DIR, entry.name)));

  await Promise.all(filesToDelete);
}

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  const warnings = [];
  const adsRecords = [];
  let leadRecords = [];

  for (const config of [SHEETS.metaAds, SHEETS.googleAds]) {
    const csv = await fetchSheetCsv(config);
    const rows = parseCsv(csv);
    adsRecords.push(...parseAdsRows(rows, config.source));
  }

  try {
    const csv = await fetchSheetCsv(SHEETS.leads);
    leadRecords = parseLeadRows(parseCsv(csv));
  } catch (error) {
    warnings.push({
      area: "leads",
      message: error.message
    });
  }

  const adsKeys = uniqueBy(adsRecords.map((record) => record.key));
  const trafficLeadsMatched = leadRecords.filter((lead) => lead.isTraffic && adsKeys.includes(lead.key)).length;
  const trafficLeadsUnmatched = leadRecords.filter((lead) => lead.isTraffic && !adsKeys.includes(lead.key)).length;

  if (trafficLeadsUnmatched > 0) {
    warnings.push({
      area: "attribution",
      message: `${trafficLeadsUnmatched} leads de tráfego não encontraram correspondência exata por source + campanha + conjunto + anúncio.`
    });
  }

  const payload = {
    generatedAt: now.toISOString(),
    buildVersion,
    taxRules: {
      meta: META_TAX_MULTIPLIER,
      google: GOOGLE_TAX_MULTIPLIER,
      combinedSpendDescription: "Meta com imposto de 1.1385 e Google sem imposto."
    },
    warnings: summarizeWarnings(warnings),
    counts: {
      adsRows: adsRecords.length,
      leadsRows: leadRecords.length,
      trafficLeadsMatched,
      trafficLeadsUnmatched
    },
    records: {
      ads: adsRecords,
      leads: leadRecords
    }
  };

  const dataFile = `dashboard-data-${buildVersion}.json`;

  await removeOldDataFiles();
  await writeJson(dataFile, payload);
  await writeJson("manifest.json", {
    buildVersion,
    generatedAt: now.toISOString(),
    dataFile: `data/${dataFile}`,
    warnings: summarizeWarnings(warnings)
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        buildVersion,
        adsRows: adsRecords.length,
        leadsRows: leadRecords.length,
        warnings
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
