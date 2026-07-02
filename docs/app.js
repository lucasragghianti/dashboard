const state = {
  data: null,
  activeTab: "combined",
  preset: "30d",
  range: {
    start: "",
    end: ""
  },
  charts: {}
};

const tabLabels = {
  combined: "Geral",
  meta: "Meta Ads",
  google: "Google Ads"
};

const formatters = {
  currency: new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 2
  }),
  number: new Intl.NumberFormat("pt-BR"),
  percent: new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  }),
  shortDate: new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit"
  }),
  fullDate: new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short"
  })
};

function safeDivide(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : 0;
}

function formatCurrency(value) {
  return formatters.currency.format(value || 0);
}

function formatNumber(value) {
  return formatters.number.format(Math.round(value || 0));
}

function formatDecimal(value) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value || 0);
}

function formatPercent(value) {
  return formatters.percent.format(value || 0);
}

function parseDate(value) {
  return new Date(`${value}T00:00:00`);
}

function toIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, amount) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + amount);
  return copy;
}

function diffDays(start, end) {
  const milliseconds = parseDate(end).getTime() - parseDate(start).getTime();
  return Math.floor(milliseconds / 86400000) + 1;
}

function pickSourceMatch(record, source) {
  return source === "combined" ? record.source === "meta" || record.source === "google" : record.source === source;
}

function compareDelta(currentValue, previousValue) {
  if (!previousValue) {
    return {
      value: null,
      label: "Sem base anterior"
    };
  }

  const delta = safeDivide(currentValue - previousValue, previousValue);
  const signal = delta > 0 ? "positive" : delta < 0 ? "negative" : "";
  const prefix = delta > 0 ? "+" : "";

  return {
    value: delta,
    signal,
    label: `${prefix}${formatPercent(delta)}`
  };
}

function metricBundle({ spend, impressions, clicks, pageViews, leadsTraffic, leadsTotal }) {
  return {
    spend,
    impressions,
    clicks,
    pageViews,
    leadsTraffic,
    leadsTotal,
    cpm: safeDivide(spend * 1000, impressions),
    ctr: safeDivide(clicks, impressions),
    cpc: safeDivide(spend, clicks),
    cpl: safeDivide(spend, leadsTraffic),
    clickToLead: safeDivide(leadsTraffic, clicks),
    pageViewToLead: safeDivide(leadsTraffic, pageViews)
  };
}

function getMaxDate(records) {
  return records.reduce((latest, record) => (record.date > latest ? record.date : latest), records[0]?.date ?? "");
}

function getMinDate(records) {
  return records.reduce((earliest, record) => (record.date < earliest ? record.date : earliest), records[0]?.date ?? "");
}

function resolvePresetRange(preset, minDate, maxDate) {
  const max = parseDate(maxDate);
  const min = parseDate(minDate);

  if (preset === "7d") {
    return {
      start: toIsoDate(addDays(max, -6)),
      end: maxDate
    };
  }

  if (preset === "30d") {
    return {
      start: toIsoDate(addDays(max, -29)),
      end: maxDate
    };
  }

  if (preset === "month") {
    return {
      start: toIsoDate(new Date(max.getFullYear(), max.getMonth(), 1)),
      end: maxDate
    };
  }

  if (preset === "prev-month") {
    const start = new Date(max.getFullYear(), max.getMonth() - 1, 1);
    const end = new Date(max.getFullYear(), max.getMonth(), 0);
    return {
      start: toIsoDate(start),
      end: toIsoDate(end)
    };
  }

  return {
    start: minDate,
    end: maxDate
  };
}

function getPreviousRange(start, end) {
  const length = diffDays(start, end);
  const currentStart = parseDate(start);
  const previousEnd = addDays(currentStart, -1);
  const previousStart = addDays(previousEnd, -(length - 1));

  return {
    start: toIsoDate(previousStart),
    end: toIsoDate(previousEnd)
  };
}

function getRangeRecords(records, source, range) {
  return records.filter((record) => {
    if (!pickSourceMatch(record, source)) {
      return false;
    }

    return record.date >= range.start && record.date <= range.end;
  });
}

function getPeriodMetrics(source, range) {
  const ads = getRangeRecords(state.data.records.ads, source, range);
  const leads = state.data.records.leads.filter((record) => {
    if (source === "combined") {
      return record.date >= range.start && record.date <= range.end;
    }

    return record.date >= range.start && record.date <= range.end && record.source === source;
  });
  const trafficLeads = leads.filter((record) => record.isTraffic && (source === "combined" ? record.source : record.source === source));

  const spend = ads.reduce((sum, record) => sum + record.spendTaxed, 0);
  const impressions = ads.reduce((sum, record) => sum + record.impressions, 0);
  const clicks = ads.reduce((sum, record) => sum + record.clicks, 0);
  const pageViews = ads.reduce((sum, record) => sum + record.pageViews, 0);

  return metricBundle({
    spend,
    impressions,
    clicks,
    pageViews,
    leadsTraffic: trafficLeads.length,
    leadsTotal: source === "combined" ? leads.length : trafficLeads.length
  });
}

function getDailySeries(source, range) {
  const ads = getRangeRecords(state.data.records.ads, source, range);
  const leads = state.data.records.leads.filter((record) => {
    if (source === "combined") {
      return record.date >= range.start && record.date <= range.end;
    }

    return record.date >= range.start && record.date <= range.end && record.source === source;
  });

  const map = new Map();
  const totalDays = diffDays(range.start, range.end);

  for (let index = 0; index < totalDays; index += 1) {
    const date = toIsoDate(addDays(parseDate(range.start), index));
    map.set(date, {
      date,
      spend: 0,
      impressions: 0,
      clicks: 0,
      pageViews: 0,
      leadsTraffic: 0
    });
  }

  for (const record of ads) {
    const entry = map.get(record.date);
    if (!entry) continue;
    entry.spend += record.spendTaxed;
    entry.impressions += record.impressions;
    entry.clicks += record.clicks;
    entry.pageViews += record.pageViews;
  }

  for (const record of leads) {
    if (!record.isTraffic) continue;
    const entry = map.get(record.date);
    if (!entry) continue;
    entry.leadsTraffic += 1;
  }

  return [...map.values()].map((entry) => ({
    ...entry,
    cpl: safeDivide(entry.spend, entry.leadsTraffic),
    cpc: safeDivide(entry.spend, entry.clicks),
    ctr: safeDivide(entry.clicks, entry.impressions)
  }));
}

function aggregateDimension(source, range, dimension) {
  const labelField = dimension === "campaign" ? "campaign" : dimension === "adSet" ? "adSet" : "ad";
  const ads = getRangeRecords(state.data.records.ads, source, range);
  const leads = state.data.records.leads.filter((record) => {
    if (!record.isTraffic) {
      return false;
    }

    if (record.date < range.start || record.date > range.end) {
      return false;
    }

    return source === "combined" ? record.source === "meta" || record.source === "google" : record.source === source;
  });
  const bucket = new Map();

  function ensureRecord(record) {
    const sourceKey = source === "combined" ? record.source || "unknown" : source;
    const key = `${sourceKey}|${record[labelField] || "sem-valor"}`;

    if (!bucket.has(key)) {
      bucket.set(key, {
        source: source === "combined" ? record.source : source,
        label: record[labelField] || "Sem valor",
        parentCampaign: record.campaign || "Sem campanha",
        parentAdSet: record.adSet || "Sem conjunto",
        spend: 0,
        impressions: 0,
        clicks: 0,
        pageViews: 0,
        leadsTraffic: 0
      });
    }

    return bucket.get(key);
  }

  for (const record of ads) {
    const entry = ensureRecord(record);
    entry.parentCampaign = record.campaign || entry.parentCampaign;
    entry.parentAdSet = record.adSet || entry.parentAdSet;
    entry.spend += record.spendTaxed;
    entry.impressions += record.impressions;
    entry.clicks += record.clicks;
    entry.pageViews += record.pageViews;
  }

  for (const record of leads) {
    const entry = ensureRecord(record);
    entry.parentCampaign = record.campaign || entry.parentCampaign;
    entry.parentAdSet = record.adSet || entry.parentAdSet;
    entry.leadsTraffic += 1;
  }

  return [...bucket.values()]
    .map((entry) => ({
      ...entry,
      cpm: safeDivide(entry.spend * 1000, entry.impressions),
      ctr: safeDivide(entry.clicks, entry.impressions),
      cpc: safeDivide(entry.spend, entry.clicks),
      cpl: safeDivide(entry.spend, entry.leadsTraffic),
      cvr: safeDivide(entry.leadsTraffic, entry.clicks)
    }))
    .sort((left, right) => {
      const leftHasLeads = left.leadsTraffic > 0;
      const rightHasLeads = right.leadsTraffic > 0;

      if (leftHasLeads && rightHasLeads) {
        return left.cpl - right.cpl;
      }

      if (leftHasLeads) return -1;
      if (rightHasLeads) return 1;
      return right.spend - left.spend;
    });
}

function humanizeTabLabel() {
  return tabLabels[state.activeTab];
}

function renderWarnings() {
  const container = document.querySelector("#warnings");
  container.innerHTML = "";

  if (!state.data.warnings?.length) {
    return;
  }

  const fragment = document.createDocumentFragment();
  state.data.warnings.forEach((warning) => {
    const div = document.createElement("div");
    div.className = "warning-card";
    div.textContent = warning.message;
    fragment.appendChild(div);
  });
  container.appendChild(fragment);
}

function renderKpis(current, previous) {
  const cards = [
    { label: "Investimento", value: current.spend, type: "currency", primary: true, previous: previous.spend },
    { label: "Impressões", value: current.impressions, type: "number", previous: previous.impressions },
    { label: "Cliques", value: current.clicks, type: "number", previous: previous.clicks },
    { label: "Page Views", value: current.pageViews, type: "number", previous: previous.pageViews },
    { label: "Leads tráfego", value: current.leadsTraffic, type: "number", primary: true, previous: previous.leadsTraffic },
    { label: "CPL tráfego", value: current.cpl, type: "currency", primary: true, previous: previous.cpl },
    { label: "Leads totais", value: current.leadsTotal, type: "number", primary: state.activeTab === "combined", previous: previous.leadsTotal },
    { label: "CTR", value: current.ctr, type: "percent", previous: previous.ctr }
  ];

  const html = cards
    .map((card) => {
      const delta = compareDelta(card.value, card.previous);
      const value =
        card.type === "currency"
          ? formatCurrency(card.value)
          : card.type === "percent"
            ? formatPercent(card.value)
            : formatNumber(card.value);

      return `
        <article class="kpi-card ${card.primary ? "primary" : ""}">
          <p class="kpi-label">${card.label}</p>
          <p class="kpi-value">${value}</p>
          <div class="kpi-meta">
            <span>${humanizeTabLabel()}</span>
            <span class="delta ${delta.signal || ""}">${delta.label}</span>
          </div>
        </article>
      `;
    })
    .join("");

  document.querySelector("#kpi-grid").innerHTML = html;
}

function renderFunnel(metrics) {
  const steps = [
    { label: "Investimento", value: formatCurrency(metrics.spend), detail: "Meta com imposto, Google sem imposto" },
    { label: "Impressões", value: formatNumber(metrics.impressions), detail: `CPM ${formatCurrency(metrics.cpm)}` },
    { label: "Cliques", value: formatNumber(metrics.clicks), detail: `CTR ${formatPercent(metrics.ctr)}` },
    { label: "Page Views", value: formatNumber(metrics.pageViews), detail: `CPC ${formatCurrency(metrics.cpc)}` },
    { label: "Leads", value: formatNumber(metrics.leadsTraffic), detail: `CPL ${formatCurrency(metrics.cpl)}` }
  ];

  document.querySelector("#funnel-grid").innerHTML = steps
    .map(
      (step) => `
        <article class="funnel-step">
          <h3>${step.label}</h3>
          <strong>${step.value}</strong>
          <span>${step.detail}</span>
        </article>
      `
    )
    .join("");
}

function renderComparisonSummary(current, previous, currentRange, previousRange) {
  const summary = [
    `${humanizeTabLabel()} de ${currentRange.start} a ${currentRange.end}.`,
    `Período anterior: ${previousRange.start} a ${previousRange.end}.`,
    `Leads tráfego ${compareDelta(current.leadsTraffic, previous.leadsTraffic).label}, investimento ${compareDelta(current.spend, previous.spend).label} e CPL ${compareDelta(current.cpl, previous.cpl).label}.`
  ].join(" ");

  document.querySelector("#comparison-summary").textContent = summary;
}

function upsertChart(key, config) {
  if (state.charts[key]) {
    state.charts[key].data = config.data;
    state.charts[key].options = config.options;
    state.charts[key].update();
    return;
  }

  state.charts[key] = new Chart(document.getElementById(key), config);
}

function chartBaseOptions() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: "index",
      intersect: false
    },
    plugins: {
      legend: {
        labels: {
          usePointStyle: true,
          boxWidth: 8,
          font: {
            family: "IBM Plex Sans"
          }
        }
      },
      tooltip: {
        callbacks: {
          label(context) {
            const label = context.dataset.label || "";
            const value = context.raw;
            if (label.includes("CTR")) return `${label}: ${formatPercent(value)}`;
            if (label.includes("CPL") || label.includes("CPC") || label.includes("Investimento")) {
              return `${label}: ${formatCurrency(value)}`;
            }
            return `${label}: ${formatNumber(value)}`;
          }
        }
      }
    },
    scales: {
      x: {
        grid: {
          display: false
        },
        ticks: {
          font: {
            family: "IBM Plex Sans"
          }
        }
      },
      y: {
        grid: {
          color: "rgba(26, 31, 29, 0.08)"
        },
        ticks: {
          font: {
            family: "IBM Plex Sans"
          }
        }
      }
    }
  };
}

function renderCharts(series) {
  const labels = series.map((entry) => formatters.shortDate.format(parseDate(entry.date)));

  upsertChart("volume-chart", {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          type: "bar",
          label: "Investimento",
          data: series.map((entry) => entry.spend),
          backgroundColor: "rgba(180, 83, 9, 0.55)",
          borderRadius: 8
        },
        {
          type: "line",
          label: "Leads tráfego",
          data: series.map((entry) => entry.leadsTraffic),
          borderColor: "#0f766e",
          backgroundColor: "#0f766e",
          pointRadius: 3,
          tension: 0.32
        }
      ]
    },
    options: chartBaseOptions()
  });

  upsertChart("traffic-chart", {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Impressões",
          data: series.map((entry) => entry.impressions),
          borderColor: "#164e63",
          backgroundColor: "rgba(22, 78, 99, 0.18)",
          tension: 0.3,
          pointRadius: 0
        },
        {
          label: "Cliques",
          data: series.map((entry) => entry.clicks),
          borderColor: "#b45309",
          backgroundColor: "rgba(180, 83, 9, 0.18)",
          tension: 0.3,
          pointRadius: 0
        },
        {
          label: "Page Views",
          data: series.map((entry) => entry.pageViews),
          borderColor: "#0f766e",
          backgroundColor: "rgba(15, 118, 110, 0.18)",
          tension: 0.3,
          pointRadius: 0
        }
      ]
    },
    options: chartBaseOptions()
  });

  upsertChart("efficiency-chart", {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "CPL",
          data: series.map((entry) => entry.cpl),
          borderColor: "#0f766e",
          backgroundColor: "rgba(15, 118, 110, 0.18)",
          tension: 0.3,
          pointRadius: 0
        },
        {
          label: "CPC",
          data: series.map((entry) => entry.cpc),
          borderColor: "#b45309",
          backgroundColor: "rgba(180, 83, 9, 0.18)",
          tension: 0.3,
          pointRadius: 0
        },
        {
          label: "CTR",
          data: series.map((entry) => entry.ctr),
          borderColor: "#164e63",
          backgroundColor: "rgba(22, 78, 99, 0.18)",
          tension: 0.3,
          pointRadius: 0
        }
      ]
    },
    options: chartBaseOptions()
  });
}

function sourcePill(source) {
  if (!source || state.activeTab !== "combined") {
    return "";
  }

  const label = source === "meta" ? "Meta" : "Google";
  return `<span class="source-pill ${source}">${label}</span>`;
}

function renderTable(tableId, rows, dimension) {
  const table = document.getElementById(tableId);

  if (!rows.length) {
    table.innerHTML = `<tbody><tr><td class="empty-state">Sem dados para o período selecionado.</td></tr></tbody>`;
    return;
  }

  const dimensionLabel = dimension === "campaign" ? "Campanha" : dimension === "adSet" ? "Conjunto" : "Anúncio";
  const extraColumn = dimension === "ad" ? "<th>Campanha</th><th>Conjunto</th>" : dimension === "adSet" ? "<th>Campanha</th>" : "";

  table.innerHTML = `
    <thead>
      <tr>
        ${state.activeTab === "combined" ? "<th>Fonte</th>" : ""}
        <th>${dimensionLabel}</th>
        ${extraColumn}
        <th>Investimento</th>
        <th>Impressões</th>
        <th>Cliques</th>
        <th>Page Views</th>
        <th>Leads</th>
        <th>CPM</th>
        <th>CTR</th>
        <th>CPC</th>
        <th>CPL</th>
        <th>CVR</th>
      </tr>
    </thead>
    <tbody>
      ${rows
        .slice(0, 30)
        .map((row) => {
          const contextColumns =
            dimension === "ad"
              ? `<td>${row.parentCampaign}</td><td>${row.parentAdSet}</td>`
              : dimension === "adSet"
                ? `<td>${row.parentCampaign}</td>`
                : "";

          return `
            <tr>
              ${state.activeTab === "combined" ? `<td>${sourcePill(row.source)}</td>` : ""}
              <td>${row.label}</td>
              ${contextColumns}
              <td>${formatCurrency(row.spend)}</td>
              <td>${formatNumber(row.impressions)}</td>
              <td>${formatNumber(row.clicks)}</td>
              <td>${formatNumber(row.pageViews)}</td>
              <td>${formatNumber(row.leadsTraffic)}</td>
              <td>${formatCurrency(row.cpm)}</td>
              <td>${formatPercent(row.ctr)}</td>
              <td>${formatCurrency(row.cpc)}</td>
              <td>${row.leadsTraffic ? formatCurrency(row.cpl) : "-"}</td>
              <td>${formatPercent(row.cvr)}</td>
            </tr>
          `;
        })
        .join("")}
    </tbody>
  `;
}

function render() {
  const currentRange = { ...state.range };
  const previousRange = getPreviousRange(currentRange.start, currentRange.end);
  const currentMetrics = getPeriodMetrics(state.activeTab, currentRange);
  const previousMetrics = getPeriodMetrics(state.activeTab, previousRange);
  const dailySeries = getDailySeries(state.activeTab, currentRange);

  renderWarnings();
  renderKpis(currentMetrics, previousMetrics);
  renderFunnel(currentMetrics);
  renderComparisonSummary(currentMetrics, previousMetrics, currentRange, previousRange);
  renderCharts(dailySeries);
  renderTable("campaign-table", aggregateDimension(state.activeTab, currentRange, "campaign"), "campaign");
  renderTable("adset-table", aggregateDimension(state.activeTab, currentRange, "adSet"), "adSet");
  renderTable("ad-table", aggregateDimension(state.activeTab, currentRange, "ad"), "ad");
}

function syncDateInputs(disabled) {
  document.getElementById("start-date").disabled = disabled;
  document.getElementById("end-date").disabled = disabled;
}

function applyPreset(preset) {
  state.preset = preset;
  const minDate = getMinDate(state.data.records.ads);
  const maxDate = getMaxDate(state.data.records.ads);
  const range = resolvePresetRange(preset, minDate, maxDate);

  if (preset !== "custom") {
    state.range = range;
    document.getElementById("start-date").value = range.start;
    document.getElementById("end-date").value = range.end;
    syncDateInputs(true);
  } else {
    syncDateInputs(false);
  }

  render();
}

async function loadData() {
  const manifestResponse = await fetch(`./data/manifest.json?ts=${Date.now()}`, { cache: "no-store" });
  const manifest = await manifestResponse.json();
  const dataResponse = await fetch(`./${manifest.dataFile}?v=${manifest.buildVersion}`, { cache: "no-store" });
  state.data = await dataResponse.json();

  document.getElementById("generated-at").textContent = formatters.fullDate.format(new Date(state.data.generatedAt));
  document.getElementById("build-version").textContent = state.data.buildVersion;

  const minDate = getMinDate(state.data.records.ads);
  const maxDate = getMaxDate(state.data.records.ads);
  const range = resolvePresetRange(state.preset, minDate, maxDate);
  state.range = range;

  document.getElementById("start-date").value = range.start;
  document.getElementById("end-date").value = range.end;
  syncDateInputs(true);
}

function bindEvents() {
  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((tab) => tab.classList.remove("active"));
      button.classList.add("active");
      state.activeTab = button.dataset.tab;
      render();
    });
  });

  document.getElementById("preset").addEventListener("change", (event) => {
    applyPreset(event.target.value);
  });

  document.getElementById("start-date").addEventListener("change", (event) => {
    state.range.start = event.target.value;
    render();
  });

  document.getElementById("end-date").addEventListener("change", (event) => {
    state.range.end = event.target.value;
    render();
  });
}

async function boot() {
  await loadData();
  bindEvents();
  render();
}

boot().catch((error) => {
  document.getElementById("warnings").innerHTML = `<div class="warning-card">${error.message}</div>`;
  console.error(error);
});
