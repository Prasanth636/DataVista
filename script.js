/* ============================================================
   DataVista AI — script.js
   Modules: State · Utils · Theme · Detection · Ingestion ·
   Filters · Sort · Table · Analytics · Chart · AI Summary ·
   Export · Event bindings
   ============================================================ */

/* ---------------- State ---------------- */
const state = {
  data: [],              // raw parsed rows
  headers: [],
  filteredData: [],
  sortedData: [],
  numericHeaders: [],
  categoricalHeaders: [],
  dateColumn: null,
  labelColumn: '',
  chartColumn: '',
  chartType: 'bar',
  chartAgg: 'sum',
  sortColumn: null,
  sortDirection: 'asc',
  currentPage: 1,
  rowsPerPage: 25,
  searchTerm: '',
  columnFilters: {},
  dateFilter: { from: null, to: null },
  reportsGenerated: 0
};

let chartInstance = null;
const palette = ['#38BDF8','#8B5CF6','#F5A524','#FB7185','#22C55E','#06B6D4','#A78BFA','#FBBF24','#F472B6','#34D399'];

/* ---------------- Utils ---------------- */
function setText(id, value){ const el = document.getElementById(id); if(el) el.textContent = value; }
function getText(id){ const el = document.getElementById(id); return el ? el.textContent : ''; }

function escapeHtml(str){
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

function formatNumber(n){
  if(n === null || n === undefined || isNaN(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function debounce(fn, delay){
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function triggerDownload(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseNumericValue(raw){
  if(typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if(raw === null || raw === undefined || typeof raw === 'boolean') return null;
  const s = String(raw).trim();
  if(!s) return null;
  const cleaned = s.replace(/[$€£¥₹,\s]/g, '').replace(/%$/, '');
  if(!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseDateValue(raw){
  if(raw === null || raw === undefined || typeof raw === 'number' || typeof raw === 'boolean') return null;
  const s = String(raw).trim();
  if(!s || parseNumericValue(s) !== null) return null;
  const isDateShape =
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s].*)?$/.test(s) ||
    /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}(?:[T\s].*)?$/.test(s) ||
    /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}/i.test(s) ||
    /^\d{1,2}[-\s]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-\s,]+\d{2,4}/i.test(s);
  if(!isDateShape) return null;

  const isoDateOnly = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if(isoDateOnly){
    const y = Number(isoDateOnly[1]), m = Number(isoDateOnly[2]), d = Number(isoDateOnly[3]);
    const dt = new Date(y, m - 1, d);
    if(dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) return dt.getTime();
    return null;
  }

  const t = Date.parse(s);
  return isNaN(t) ? null : t;
}

function parseDateInputBoundary(yyyyMmDd, isEndOfDay){
  if(!yyyyMmDd) return null;
  const parts = yyyyMmDd.split('-').map(Number);
  if(parts.length !== 3 || parts.some(isNaN)) return null;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d, isEndOfDay ? 23 : 0, isEndOfDay ? 59 : 0, isEndOfDay ? 59 : 0, isEndOfDay ? 999 : 0).getTime();
}

/* ---------------- Toasts & Loading ---------------- */
function showToast(message, type = 'info'){
  const container = document.getElementById('toastContainer');
  const icons = { success: '✓', error: '!', info: 'ℹ' };
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.setAttribute('role', 'status');
  toast.title = 'Click to dismiss';

  const iconEl = document.createElement('span');
  iconEl.className = 'toast-icon';
  iconEl.textContent = icons[type] || icons.info;

  const textEl = document.createElement('span');
  textEl.textContent = message;

  toast.appendChild(iconEl);
  toast.appendChild(textEl);
  container.appendChild(toast);

  const dismiss = () => {
    if(toast.classList.contains('toast-exit')) return;
    toast.classList.add('toast-exit');
    setTimeout(() => toast.remove(), 250);
  };
  toast.addEventListener('click', dismiss);
  setTimeout(dismiss, 4500);
}

function showLoading(text){
  document.getElementById('loadingText').textContent = text;
  document.getElementById('loadingOverlay').classList.remove('hidden');
}

function hideLoading(){
  document.getElementById('loadingOverlay').classList.add('hidden');
}

/* ---------------- Theme ---------------- */
function initTheme(){
  const saved = localStorage.getItem('datavista-theme');
  if(saved === 'light') applyTheme('light');
}

function applyTheme(mode){
  const isLight = mode === 'light';
  document.body.classList.toggle('light-mode', isLight);
  document.getElementById('iconSun').classList.toggle('hidden', isLight);
  document.getElementById('iconMoon').classList.toggle('hidden', !isLight);
  localStorage.setItem('datavista-theme', mode);
}

function toggleTheme(){
  const isLight = document.body.classList.contains('light-mode');
  applyTheme(isLight ? 'dark' : 'light');
  if(chartInstance) updateChart();
}

/* ---------------- Column detection ---------------- */
function detectNumericHeaders(data, headers){
  const sampleSize = Math.min(data.length, 500);
  return headers.filter(h => {
    let numericCount = 0, total = 0;
    for(let i = 0; i < sampleSize; i++){
      const v = data[i][h];
      if(v === '' || v == null) continue;
      total++;
      if(parseNumericValue(v) !== null) numericCount++;
    }
    return total > 0 && (numericCount / total) > 0.6;
  });
}

function detectDateHeader(data, headers, numericHeaders){
  const candidates = headers.filter(h => !numericHeaders.includes(h));
  const sampleSize = Math.min(data.length, 200);
  for(const h of candidates){
    let hits = 0, total = 0;
    for(let i = 0; i < sampleSize; i++){
      const v = data[i][h];
      if(v === '' || v == null) continue;
      total++;
      if(parseDateValue(v) !== null) hits++;
    }
    if(total > 0 && (hits / total) > 0.7) return h;
  }
  return null;
}

function detectLabelColumn(headers, numericHeaders, dateColumn){
  const nonNumeric = headers.filter(h => !numericHeaders.includes(h) && h !== dateColumn);
  const preferred = nonNumeric.find(h => /name|product|customer|category|item|title|order/i.test(h));
  if(preferred) return preferred;
  if(nonNumeric.length > 0) return nonNumeric[0];
  return headers[0] || '';
}

function detectDefaultChartColumn(numericHeaders){
  if(numericHeaders.length === 0) return '';
  // Prefer primary business metrics over price/quantity/ID columns
  const primary = numericHeaders.find(h => /sales|revenue|profit|amount|total/i.test(h));
  if(primary) return primary;
  const secondary = numericHeaders.find(h => /price|qty|quantity|value|score/i.test(h));
  if(secondary) return secondary;
  const nonId = numericHeaders.find(h => !/(^id$|_id$|id$|row|index)/i.test(h));
  return nonId || numericHeaders[0];
}

function detectCategoricalHeaders(data, headers, numericHeaders, dateColumn){
  const candidates = headers.filter(h => !numericHeaders.includes(h) && h !== dateColumn);
  const result = [];
  candidates.forEach(h => {
    const set = new Set();
    for(let i = 0; i < data.length; i++){
      const v = data[i][h];
      if(v === '' || v == null) continue;
      set.add(v);
      if(set.size > 30) break;
    }
    if(set.size >= 2 && set.size <= 30) result.push(h);
  });
  return result;
}

/* ---------------- Ingestion ---------------- */
function handleFile(file){
  if(!file) return;

  if(!file.name.toLowerCase().endsWith('.csv')){
    showToast('Please upload a .csv file.', 'error');
    return;
  }

  if(typeof Papa === 'undefined'){
    showToast('CSV parser library failed to load. Please refresh and try again.', 'error');
    return;
  }

  showLoading('Parsing dataset…');

  Papa.parse(file, {
    header: true,
    skipEmptyLines: 'greedy',
    complete: function(results){
      hideLoading();

      if(results.errors && results.errors.length > 0){
        showToast(`Parsed with ${results.errors.length} row issue(s) — malformed rows may be skipped.`, 'error');
      }

      const headers = (results.meta.fields || []).filter(Boolean);
      const data = (results.data || []).filter(row => headers.some(h => row[h] !== '' && row[h] != null));

      if(data.length === 0 || headers.length === 0){
        showToast('That CSV appears to be empty or unreadable.', 'error');
        return;
      }

      loadDataset(data, headers, file.name);
    },
    error: function(err){
      hideLoading();
      showToast('Failed to parse the file: ' + err.message, 'error');
    }
  });
}

function loadDataset(data, headers, fileName){
  state.data = data;
  state.headers = headers;
  state.numericHeaders = detectNumericHeaders(data, headers);
  state.dateColumn = detectDateHeader(data, headers, state.numericHeaders);
  state.categoricalHeaders = detectCategoricalHeaders(data, headers, state.numericHeaders, state.dateColumn);
  state.labelColumn = detectLabelColumn(headers, state.numericHeaders, state.dateColumn);
  state.chartColumn = detectDefaultChartColumn(state.numericHeaders);
  state.chartType = 'bar';
  state.chartAgg = 'sum';
  document.getElementById('chartType').value = 'bar';
  document.getElementById('chartAgg').value = 'sum';
  state.sortColumn = null;
  state.sortDirection = 'asc';
  state.currentPage = 1;
  state.rowsPerPage = parseInt(document.getElementById('rowsPerPage').value, 10) || 25;
  state.searchTerm = '';
  document.getElementById('tableSearch').value = '';
  state.columnFilters = {};
  state.dateFilter = { from: null, to: null };
  state.reportsGenerated = 0;

  document.getElementById('fileNameLabel').textContent = `Loaded: ${fileName} (${data.length.toLocaleString()} rows)`;
  document.getElementById('clearDatasetBtn').classList.remove('hidden');
  setStatAnimated('rows', data.length.toLocaleString());
  setStatAnimated('columns', headers.length);
  setText('reports', '0');

  setControlsDisabled(false);
  populateColumnSelects();
  buildFilterUI();
  recomputePipeline();

  showToast(`Loaded ${data.length.toLocaleString()} rows successfully.`, 'success');
}

function clearDataset(){
  state.data = [];
  state.headers = [];
  state.filteredData = [];
  state.sortedData = [];
  state.numericHeaders = [];
  state.categoricalHeaders = [];
  state.dateColumn = null;
  state.labelColumn = '';
  state.chartColumn = '';
  state.chartType = 'bar';
  state.chartAgg = 'sum';
  state.sortColumn = null;
  state.sortDirection = 'asc';
  state.currentPage = 1;
  state.searchTerm = '';
  state.columnFilters = {};
  state.dateFilter = { from: null, to: null };
  state.reportsGenerated = 0;

  document.getElementById('fileNameLabel').textContent = '';
  document.getElementById('clearDatasetBtn').classList.add('hidden');
  document.getElementById('tableSearch').value = '';
  document.getElementById('filterContainer').innerHTML = '';
  document.getElementById('labelColumn').innerHTML = '';
  document.getElementById('chartColumn').innerHTML = '';
  document.getElementById('chartType').value = 'bar';
  document.getElementById('chartAgg').value = 'sum';
  setText('rows', '0');
  setText('columns', '0');
  setText('charts', '0');
  setText('reports', '0');

  setControlsDisabled(true);
  renderTable();
  updateAnalytics();
  updateChart();
  updateAiSummary();
  showToast('Workspace cleared.', 'info');
}

function setControlsDisabled(disabled){
  ['tableSearch','rowsPerPage','downloadCsvBtn','downloadCsvBtn2','labelColumn','chartType','chartAgg','downloadChartBtn','downloadChartBtn2','downloadPdfBtn']
    .forEach(id => { const el = document.getElementById(id); if(el) el.disabled = disabled; });
  document.getElementById('chartColumn').disabled = disabled || state.numericHeaders.length === 0;
}

const SAMPLE_DATASET_CSV = [
  'OrderDate,Product,Category,Region,Price,Quantity,Sales,Profit',
  '2026-08-01,AeroBook Pro 15,Electronics,North,"$1,250",4,"$5,000","$1,120"',
  '2026-08-02,ErgoMesh Chair,Furniture,West,$320,6,"$1,920",$480',
  '2026-08-03,Lumina 4K Monitor,Electronics,East,$490,5,"$2,450",$610',
  '2026-08-04,Standing Desk Oak,Furniture,South,$680,3,"$2,040",$510',
  '2026-08-05,Arc Wireless Mouse,Electronics,North,$65,18,"$1,170",$420',
  '2026-08-06,Thermal Paper Pack,Office Supplies,East,$28,25,$700,$245',
  '2026-08-07,MechKey Tactile,Electronics,West,$145,9,"$1,305",$390',
  '2026-08-08,Executive Filing Unit,Furniture,North,$410,4,"$1,640",$360',
  '2026-08-09,Gel Pen Box (50ct),Office Supplies,South,$22,30,$660,$260',
  '2026-08-10,NoiseCancel Buds,Electronics,East,$210,7,"$1,470",$440',
  '2026-08-11,Bamboo Desk Organizer,Office Supplies,West,$42,14,$588,$210',
  '2026-08-12,Studio Acoustic Panel,Furniture,South,$185,8,"$1,480",$370'
].join('\n');

function loadSampleDataset(){
  if(typeof Papa === 'undefined'){
    showToast('CSV parser library failed to load. Please refresh and try again.', 'error');
    return;
  }
  const results = Papa.parse(SAMPLE_DATASET_CSV, { header: true, skipEmptyLines: 'greedy' });
  const headers = (results.meta.fields || []).filter(Boolean);
  loadDataset(results.data, headers, 'sample-sales-2026.csv');
  document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
}

function populateColumnSelects(){
  const labelSelect = document.getElementById('labelColumn');
  const chartSelect = document.getElementById('chartColumn');

  labelSelect.innerHTML = state.headers.map(h => `<option value="${escapeHtml(h)}">${escapeHtml(h)}</option>`).join('');
  labelSelect.value = state.labelColumn;

  if(state.numericHeaders.length > 0){
    chartSelect.innerHTML = state.numericHeaders.map(h => `<option value="${escapeHtml(h)}">${escapeHtml(h)}</option>`).join('');
    chartSelect.value = state.chartColumn;
  } else {
    chartSelect.innerHTML = `<option value="">No numeric columns detected</option>`;
  }
}

/* ---------------- Filters ---------------- */
function buildFilterUI(){
  const container = document.getElementById('filterContainer');
  container.innerHTML = '';

  state.categoricalHeaders.forEach(h => {
    const values = Array.from(new Set(state.data.map(r => r[h]).filter(v => v !== '' && v != null))).sort();
    const chip = document.createElement('div');
    chip.className = 'filter-chip';

    const label = document.createElement('label');
    label.textContent = h;

    const select = document.createElement('select');
    select.innerHTML = `<option value="__all__">All</option>` +
      values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    select.addEventListener('change', () => {
      state.columnFilters[h] = select.value;
      recomputePipeline();
    });

    chip.appendChild(label);
    chip.appendChild(select);
    container.appendChild(chip);
  });

  if(state.dateColumn){
    const fromChip = document.createElement('div');
    fromChip.className = 'filter-chip';
    fromChip.innerHTML = `<label>${escapeHtml(state.dateColumn)} — From</label>`;
    const fromInput = document.createElement('input');
    fromInput.type = 'date';
    fromInput.addEventListener('change', () => {
      state.dateFilter.from = fromInput.value || null;
      recomputePipeline();
    });
    fromChip.appendChild(fromInput);
    container.appendChild(fromChip);

    const toChip = document.createElement('div');
    toChip.className = 'filter-chip';
    toChip.innerHTML = `<label>${escapeHtml(state.dateColumn)} — To</label>`;
    const toInput = document.createElement('input');
    toInput.type = 'date';
    toInput.addEventListener('change', () => {
      state.dateFilter.to = toInput.value || null;
      recomputePipeline();
    });
    toChip.appendChild(toInput);
    container.appendChild(toChip);
  }
}

function applyFilters(){
  let result = state.data;

  Object.entries(state.columnFilters).forEach(([col, val]) => {
    if(val && val !== '__all__'){
      result = result.filter(r => String(r[col]) === val);
    }
  });

  if(state.dateColumn && (state.dateFilter.from || state.dateFilter.to)){
    const fromMs = parseDateInputBoundary(state.dateFilter.from, false);
    const toMs = parseDateInputBoundary(state.dateFilter.to, true);
    result = result.filter(r => {
      const t = parseDateValue(r[state.dateColumn]);
      if(t === null) return false;
      if(fromMs !== null && t < fromMs) return false;
      if(toMs !== null && t > toMs) return false;
      return true;
    });
  }

  if(state.searchTerm){
    const term = state.searchTerm.toLowerCase();
    result = result.filter(row => state.headers.some(h => String(row[h] ?? '').toLowerCase().includes(term)));
  }

  state.filteredData = result;
}

/* ---------------- Sort ---------------- */
function applySort(){
  if(!state.sortColumn){
    state.sortedData = state.filteredData;
    return;
  }
  const col = state.sortColumn;
  const isNumeric = state.numericHeaders.includes(col);
  const dir = state.sortDirection === 'asc' ? 1 : -1;

  state.sortedData = [...state.filteredData].sort((a, b) => {
    const rawA = a[col], rawB = b[col];
    if(isNumeric){
      const va = parseNumericValue(rawA), vb = parseNumericValue(rawB);
      if(va === null && vb === null){
        return String(rawA ?? '').localeCompare(String(rawB ?? '')) * dir;
      }
      if(va === null) return 1;
      if(vb === null) return -1;
      return (va - vb) * dir;
    }
    const sa = String(rawA ?? ''), sb = String(rawB ?? '');
    if(!sa && !sb) return 0;
    if(!sa) return 1;
    if(!sb) return -1;
    return sa.localeCompare(sb) * dir;
  });
}

/* ---------------- Table ---------------- */
function setStatAnimated(id, value){
  const el = document.getElementById(id);
  if(!el) return;
  const changed = el.textContent !== String(value);
  el.textContent = value;
  if(changed){
    const card = el.closest('.stat');
    if(card){
      card.classList.remove('stat-updated');
      void card.offsetWidth;
      card.classList.add('stat-updated');
    }
  }
}

function updateFilterStatusBar(){
  const bar = document.getElementById('filterStatusBar');
  const badge = document.getElementById('rowCountBadge');
  const resetBtn = document.getElementById('resetFiltersBtn');
  if(!bar || !badge || !resetBtn) return;

  if(state.data.length === 0){
    bar.classList.add('hidden');
    return;
  }

  bar.classList.remove('hidden');
  badge.textContent = state.filteredData.length === state.data.length
    ? `Showing all ${state.data.length.toLocaleString()} rows`
    : `Showing ${state.filteredData.length.toLocaleString()} of ${state.data.length.toLocaleString()} rows`;

  const hasFilters = Boolean(state.searchTerm) ||
    Boolean(state.sortColumn) ||
    Boolean(state.dateFilter.from || state.dateFilter.to) ||
    Object.values(state.columnFilters).some(v => v && v !== '__all__');
  resetBtn.classList.toggle('hidden', !hasFilters);
}

function resetFiltersAndSort(){
  state.searchTerm = '';
  state.columnFilters = {};
  state.dateFilter = { from: null, to: null };
  state.sortColumn = null;
  state.sortDirection = 'asc';
  document.getElementById('tableSearch').value = '';
  document.querySelectorAll('#filterContainer select').forEach(s => { s.value = '__all__'; });
  document.querySelectorAll('#filterContainer input[type="date"]').forEach(i => { i.value = ''; });
  recomputePipeline();
}

function renderTable(){
  const table = document.getElementById('dataTable');
  const emptyState = document.getElementById('previewEmptyState');
  const pagination = document.getElementById('pagination');
  const theadRow = document.getElementById('tableHeadRow');
  const tbody = document.getElementById('tableBody');

  updateFilterStatusBar();

  if(state.filteredData.length === 0){
    table.classList.add('hidden');
    pagination.classList.add('hidden');
    emptyState.classList.remove('hidden');
    emptyState.textContent = state.data.length === 0
      ? 'No dataset uploaded yet. Upload a CSV to see a live preview here.'
      : 'No rows match your search or filters.';
    return;
  }

  emptyState.classList.add('hidden');
  table.classList.remove('hidden');
  pagination.classList.remove('hidden');

  theadRow.innerHTML = state.headers.map(h => {
    const isSorted = state.sortColumn === h;
    const ariaSort = isSorted ? (state.sortDirection === 'asc' ? 'ascending' : 'descending') : 'none';
    const arrow = isSorted
      ? `<span class="sort-arrow">${state.sortDirection === 'asc' ? '▲' : '▼'}</span>`
      : `<span class="sort-arrow muted">⇅</span>`;
    return `<th data-col="${escapeHtml(h)}" scope="col" tabindex="0" aria-sort="${ariaSort}" title="Click to sort by ${escapeHtml(h)}">${escapeHtml(h)}${arrow}</th>`;
  }).join('');

  const totalRows = state.sortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / state.rowsPerPage));
  state.currentPage = Math.min(state.currentPage, totalPages);
  const start = (state.currentPage - 1) * state.rowsPerPage;
  const pageRows = state.sortedData.slice(start, start + state.rowsPerPage);

  const frag = document.createDocumentFragment();
  pageRows.forEach(row => {
    const tr = document.createElement('tr');
    tr.innerHTML = state.headers.map(h => {
      const val = escapeHtml(row[h] ?? '');
      return `<td title="${val}">${val}</td>`;
    }).join('');
    frag.appendChild(tr);
  });
  tbody.innerHTML = '';
  tbody.appendChild(frag);

  document.getElementById('pageInfo').textContent = `Page ${state.currentPage} of ${totalPages} · ${totalRows.toLocaleString()} rows`;
  document.getElementById('prevPageBtn').disabled = state.currentPage <= 1;
  document.getElementById('nextPageBtn').disabled = state.currentPage >= totalPages;
}

/* ---------------- Analytics ---------------- */
function computeColumnStats(data, col){
  const numeric = data.map(r => parseNumericValue(r[col])).filter(v => v !== null);
  if(numeric.length === 0) return null;

  const sum = numeric.reduce((a, b) => a + b, 0);
  const mean = sum / numeric.length;
  const sorted = [...numeric].sort((a, b) => a - b);
  const median = sorted.length % 2 === 0
    ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : sorted[Math.floor(sorted.length / 2)];

  const freq = new Map();
  numeric.forEach(v => freq.set(v, (freq.get(v) || 0) + 1));
  let maxFreq = 0;
  freq.forEach(count => { if(count > maxFreq) maxFreq = count; });
  let modeDisplay = 'No mode';
  if(maxFreq > 1){
    const modes = [];
    freq.forEach((count, val) => { if(count === maxFreq) modes.push(val); });
    modes.sort((a, b) => a - b);
    modeDisplay = modes.length > 2
      ? `${formatNumber(modes[0])}, ${formatNumber(modes[1])} (+${modes.length - 2})`
      : modes.map(formatNumber).join(', ');
  }

  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const range = max - min;
  const variance = numeric.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / numeric.length;
  const stddev = Math.sqrt(variance);
  const uniqueValues = new Set(numeric).size;

  return { mean, median, modeDisplay, min, max, range, sum, count: numeric.length, stddev, variance, uniqueValues };
}

function computeDatasetWideStats(data){
  let missing = 0;
  data.forEach(row => {
    state.headers.forEach(h => {
      if(row[h] === '' || row[h] == null) missing++;
    });
  });
  return { numericColumns: state.numericHeaders.length, missingValues: missing };
}

function updateAnalytics(){
  const wide = computeDatasetWideStats(state.filteredData);
  setStatAnimated('numericColumns', wide.numericColumns);
  setStatAnimated('missingValues', wide.missingValues.toLocaleString());

  const badge = document.getElementById('analyticsColumnBadge');
  if(badge){
    badge.classList.toggle('hidden', !state.chartColumn);
    if(state.chartColumn) badge.textContent = `Column: ${state.chartColumn}`;
  }

  const fields = ['mean','median','mode','min','max','range','sum','sampleCount','stddev','variance','uniqueValues'];

  if(!state.chartColumn){
    fields.forEach(id => setText(id, '—'));
    return;
  }

  const stats = computeColumnStats(state.filteredData, state.chartColumn);
  if(!stats){
    fields.forEach(id => setText(id, '—'));
    return;
  }

  setStatAnimated('mean', formatNumber(stats.mean));
  setStatAnimated('median', formatNumber(stats.median));
  setStatAnimated('mode', stats.modeDisplay);
  setStatAnimated('min', formatNumber(stats.min));
  setStatAnimated('max', formatNumber(stats.max));
  setStatAnimated('range', formatNumber(stats.range));
  setStatAnimated('sum', formatNumber(stats.sum));
  setStatAnimated('sampleCount', stats.count.toLocaleString());
  setStatAnimated('stddev', formatNumber(stats.stddev));
  setStatAnimated('variance', formatNumber(stats.variance));
  setStatAnimated('uniqueValues', stats.uniqueValues.toLocaleString());
}

/* ---------------- Chart ---------------- */
function getChartSeries(type, labelCol, chartCol, aggMode = 'sum'){
  const rows = state.filteredData;
  if(type === 'scatter'){
    const sampled = rows.length <= 150 ? rows : rows.filter((_, i) => i % Math.ceil(rows.length / 150) === 0);
    return {
      rows: sampled,
      labels: [],
      values: sampled.map(r => parseNumericValue(r[chartCol])),
      note: rows.length > 150 ? `Showing ${sampled.length} sampled points out of ${rows.length.toLocaleString()} rows.` : ''
    };
  }

  // Group and aggregate duplicate labels unless Raw Rows mode is selected
  if(aggMode !== 'raw'){
    const grouped = new Map();
    let hasNumericValues = false;
    rows.forEach((r, i) => {
      const rawLabel = labelCol ? r[labelCol] : `Row ${i + 1}`;
      const label = (rawLabel === '' || rawLabel == null) ? `Row ${i + 1}` : String(rawLabel);
      const val = parseNumericValue(r[chartCol]);
      if(val !== null) hasNumericValues = true;
      const entry = grouped.get(label) || { sum: 0, count: 0 };
      if(val !== null){
        entry.sum += val;
        entry.count++;
      }
      grouped.set(label, entry);
    });

    if(grouped.size < rows.length && grouped.size <= 50 && hasNumericValues){
      const labels = Array.from(grouped.keys());
      const values = labels.map(k => {
        const e = grouped.get(k);
        if(e.count === 0) return null;
        return aggMode === 'avg' ? e.sum / e.count : e.sum;
      });
      const verb = aggMode === 'avg' ? 'averaged' : 'summed';
      return {
        rows,
        labels,
        values,
        note: `Aggregated (${verb}) across ${labels.length} unique "${labelCol || 'Row'}" groups from ${rows.length.toLocaleString()} rows.`
      };
    }
  }

  if(rows.length <= 50){
    const labels = rows.map((r, i) => {
      const raw = labelCol ? r[labelCol] : '';
      return (raw === '' || raw == null) ? `Row ${i + 1}` : String(raw);
    });
    const values = rows.map(r => parseNumericValue(r[chartCol]));
    return { rows, labels, values, note: '' };
  }

  const stride = Math.ceil(rows.length / 50);
  const sampled = [];
  for(let i = 0; i < rows.length; i += stride) sampled.push(rows[i]);
  const labels = sampled.map((r, i) => {
    const raw = labelCol ? r[labelCol] : '';
    return (raw === '' || raw == null) ? `Row ${i * stride + 1}` : String(raw);
  });
  const values = sampled.map(r => parseNumericValue(r[chartCol]));
  return {
    rows: sampled,
    labels,
    values,
    note: `Showing a sampled view of ${sampled.length} of ${rows.length.toLocaleString()} rows for readability.`
  };
}

function buildChartConfig(type, labels, values, rows, labelCol){
  const isCircular = type === 'pie' || type === 'doughnut';
  const isRadar = type === 'radar';
  const isScatter = type === 'scatter';
  const isHBar = type === 'horizontalBar';
  const actualType = isHBar ? 'bar' : type;
  const valueScaleKey = isHBar ? 'x' : 'y';

  const isLight = document.body.classList.contains('light-mode');
  const tickColor = isLight ? '#475569' : '#94A3B8';
  const gridColor = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.14)';
  const surfaceBorder = isLight ? '#FFFFFF' : '#131B2E';

  let datasets;
  let scatterUsesRowIndex = false;
  if(isScatter){
    const points = [];
    rows.forEach((r, i) => {
      const yv = values[i];
      if(yv === null) return;
      const xv = parseNumericValue(r[labelCol]);
      if(xv === null) scatterUsesRowIndex = true;
      points.push({ x: xv === null ? i + 1 : xv, y: yv });
    });
    datasets = [{ label: state.chartColumn, data: points, backgroundColor: palette[0], borderColor: palette[0], pointRadius: 4 }];
  } else {
    const sliceColors = labels.map((_, i) => palette[i % palette.length]);
    datasets = [{
      label: state.chartColumn,
      data: values,
      backgroundColor: isCircular ? sliceColors : (isRadar ? 'rgba(139,92,246,0.28)' : palette[0]),
      borderColor: isRadar ? palette[1] : (type === 'line' ? palette[0] : surfaceBorder),
      borderWidth: isRadar ? 2 : (isCircular ? 2 : 1),
      borderRadius: actualType === 'bar' ? 6 : 0,
      fill: (type === 'line' || isRadar),
      spanGaps: type === 'line',
      tension: 0.35,
      pointBackgroundColor: palette[0]
    }];
  }

  const scales = {};
  if(isRadar){
    scales.r = {
      ticks: { color: tickColor, backdropColor: 'transparent' },
      grid: { color: gridColor },
      angleLines: { color: gridColor },
      pointLabels: { color: tickColor }
    };
  } else if(!isCircular){
    const otherAxis = isHBar ? 'y' : 'x';
    scales[valueScaleKey] = {
      beginAtZero: !isScatter,
      ticks: { color: tickColor },
      grid: { color: gridColor }
    };
    scales[otherAxis] = {
      ticks: { color: tickColor },
      grid: { color: gridColor },
      ...(isScatter ? {
        title: {
          display: true,
          text: scatterUsesRowIndex ? `Row Index (${labelCol || 'X'} is non-numeric)` : (labelCol || 'X'),
          color: tickColor
        }
      } : {})
    };
  }

  return {
    type: actualType,
    data: { labels: isScatter ? undefined : labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: isHBar ? 'y' : 'x',
      animation: { duration: 420, easing: 'easeOutQuart' },
      plugins: {
        legend: {
          display: isCircular || isRadar,
          labels: { color: tickColor }
        },
        tooltip: {
          backgroundColor: isLight ? '#0F172A' : '#1E293B',
          titleColor: '#F8FAFC',
          bodyColor: '#E2E8F0',
          borderColor: 'rgba(56,189,248,0.35)',
          borderWidth: 1,
          padding: 10,
          cornerRadius: 8
        }
      },
      scales
    }
  };
}

function updateChart(){
  const canvas = document.getElementById('barChart');
  const emptyState = document.getElementById('chartEmptyState');
  const sampleNote = document.getElementById('chartSampleNote');

  if(typeof Chart === 'undefined'){
    if(chartInstance){ chartInstance.destroy(); chartInstance = null; }
    canvas.classList.add('hidden');
    emptyState.classList.remove('hidden');
    emptyState.textContent = 'Chart library failed to load. Please refresh the page.';
    sampleNote.classList.add('hidden');
    setText('charts', '0');
    return;
  }

  if(!state.chartColumn || state.filteredData.length === 0){
    if(chartInstance){ chartInstance.destroy(); chartInstance = null; }
    canvas.classList.add('hidden');
    emptyState.classList.remove('hidden');
    emptyState.textContent = 'Upload a dataset with at least one numeric column to see a chart.';
    sampleNote.classList.add('hidden');
    setText('charts', '0');
    return;
  }

  canvas.classList.remove('hidden');
  emptyState.classList.add('hidden');

  const { rows, labels, values, note } = getChartSeries(state.chartType, state.labelColumn, state.chartColumn, state.chartAgg);
  sampleNote.classList.toggle('hidden', !note);
  if(note) sampleNote.textContent = note;

  const config = buildChartConfig(state.chartType, labels, values, rows, state.labelColumn);

  if(chartInstance) chartInstance.destroy();
  chartInstance = new Chart(canvas, config);
  setText('charts', '1');
}

/* ---------------- AI Summary ---------------- */
function updateAiSummary(){
  const el = document.getElementById('aiSummaryText');
  const rows = state.filteredData;

  if(rows.length === 0){
    el.textContent = state.data.length === 0
      ? 'Upload a dataset to generate an automatic summary of your data.'
      : 'No rows match the current filters — adjust or clear filters to see insights.';
    return;
  }

  if(state.numericHeaders.length === 0){
    el.textContent = `The dataset contains ${rows.length.toLocaleString()} rows and ${state.headers.length} columns. No numeric columns were detected for deeper analysis.`;
    return;
  }

  const numeric = state.numericHeaders;
  const primaryCol = state.chartColumn || detectDefaultChartColumn(numeric);
  const secondaryCol = numeric.find(h => h !== primaryCol && /profit|margin|sales|revenue|amount|total/i.test(h))
    || numeric.find(h => h !== primaryCol && !/(^id$|_id$|id$|row|index)/i.test(h))
    || null;
  const catCol = state.categoricalHeaders.find(h => /category|segment|region|state|type/i.test(h)) || state.categoricalHeaders[0];

  const primaryStats = computeColumnStats(rows, primaryCol);
  const secondaryStats = secondaryCol ? computeColumnStats(rows, secondaryCol) : null;
  const wide = computeDatasetWideStats(rows);

  let sentence = `The filtered view contains ${rows.length.toLocaleString()} rows and ${state.headers.length} columns.`;
  if(primaryStats){
    sentence += ` ${primaryCol} averages ${formatNumber(primaryStats.mean)} (median ${formatNumber(primaryStats.median)}, total ${formatNumber(primaryStats.sum)}).`;
  }
  if(secondaryStats){
    sentence += ` ${secondaryCol} ranges from ${formatNumber(secondaryStats.min)} to ${formatNumber(secondaryStats.max)}.`;
  }
  sentence += ` Across the dataset, there are ${wide.missingValues.toLocaleString()} missing cell value(s).`;

  if(catCol && primaryStats){
    const totals = new Map();
    rows.forEach(r => {
      const rawCat = r[catCol];
      const key = (rawCat === '' || rawCat == null) ? 'Unknown' : String(rawCat);
      const v = parseNumericValue(r[primaryCol]);
      if(v !== null) totals.set(key, (totals.get(key) || 0) + v);
    });
    let topKey = null, topVal = -Infinity;
    totals.forEach((v, k) => { if(v > topVal){ topVal = v; topKey = k; } });
    if(topKey !== null) sentence += ` Top ${catCol.toLowerCase()} by ${primaryCol.toLowerCase()} is ${topKey} (${formatNumber(topVal)}).`;
  }

  el.textContent = sentence;
}

/* ---------------- Pipeline ---------------- */
function recomputePipeline(){
  applyFilters();
  applySort();
  state.currentPage = 1;
  renderTable();
  updateAnalytics();
  updateChart();
  updateAiSummary();
}
const debouncedRecompute = debounce(recomputePipeline, 250);

/* ---------------- Export ---------------- */
function registerReport(){
  state.reportsGenerated++;
  setText('reports', state.reportsGenerated);
}

function downloadCsv(){
  if(typeof Papa === 'undefined'){ showToast('CSV library failed to load.', 'error'); return; }
  if(state.sortedData.length === 0){ showToast('No data to export.', 'error'); return; }
  const csv = '\uFEFF' + Papa.unparse(state.sortedData);
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), 'datavista-export.csv');
  registerReport();
  showToast('CSV downloaded.', 'success');
}

function getChartImageWithBackground(bgColor){
  const src = chartInstance.canvas;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = src.width;
  exportCanvas.height = src.height;
  const ctx = exportCanvas.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  ctx.drawImage(src, 0, 0);
  return exportCanvas.toDataURL('image/png');
}

function downloadChartPng(){
  if(!chartInstance){ showToast('No chart to export yet.', 'error'); return; }
  const isLight = document.body.classList.contains('light-mode');
  const url = getChartImageWithBackground(isLight ? '#FFFFFF' : '#131B2E');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'datavista-chart.png';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  registerReport();
  showToast('Chart image downloaded.', 'success');
}

function toPdfSafeText(str){
  return String(str ?? '').replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014]/g, '');
}

function downloadPdfReport(){
  if(!window.jspdf || !window.jspdf.jsPDF){
    showToast('PDF library failed to load. Please refresh and try again.', 'error');
    return;
  }
  if(state.filteredData.length === 0){ showToast('Upload data before generating a report.', 'error'); return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  if(typeof doc.autoTable !== 'function'){
    showToast('PDF table plugin failed to load.', 'error');
    return;
  }

  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text('DataVista AI - Analytics Report', 14, 18);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(toPdfSafeText(`Generated ${new Date().toLocaleString()}`), 14, 25);

  doc.setFontSize(11);
  doc.setTextColor(30);
  const summary = toPdfSafeText(document.getElementById('aiSummaryText').textContent);
  const summaryLines = doc.splitTextToSize(summary, 180);
  doc.text(summaryLines, 14, 34);

  const statsRows = [
    ['Mean', getText('mean')], ['Median', getText('median')], ['Mode', getText('mode')],
    ['Minimum', getText('min')], ['Maximum', getText('max')], ['Range', getText('range')],
    ['Sum', getText('sum')], ['Valid Values', getText('sampleCount')], ['Std. Deviation', getText('stddev')],
    ['Variance', getText('variance')], ['Numeric Cols (Dataset)', getText('numericColumns')],
    ['Missing (Dataset)', getText('missingValues')], ['Unique Values', getText('uniqueValues')]
  ].map(([k, v]) => [k, toPdfSafeText(v)]);

  doc.autoTable({
    startY: 34 + summaryLines.length * 5.2 + 6,
    head: [['Metric', 'Value']],
    body: statsRows,
    theme: 'grid',
    headStyles: { fillColor: [56, 189, 248] }
  });

  if(chartInstance){
    const isLight = document.body.classList.contains('light-mode');
    const imgData = getChartImageWithBackground(isLight ? '#FFFFFF' : '#131B2E');
    const canvas = chartInstance.canvas;
    const ratio = canvas.width > 0 && canvas.height > 0 ? canvas.height / canvas.width : 0.5;
    let imgW = 180;
    let imgH = imgW * ratio;
    if(imgH > 115){
      imgH = 115;
      imgW = imgH / ratio;
    }

    const pageHeight = doc.internal.pageSize.getHeight();
    let headingY = doc.lastAutoTable.finalY + 12;
    if(headingY + 6 + imgH > pageHeight - 14){
      doc.addPage();
      headingY = 20;
    }

    doc.setFontSize(11);
    doc.setTextColor(30);
    doc.text(toPdfSafeText(`Chart: ${state.chartColumn} (${state.chartType})`), 14, headingY);
    doc.addImage(imgData, 'PNG', 14, headingY + 5, imgW, imgH);
  }

  doc.save('datavista-report.pdf');
  registerReport();
  showToast('PDF report downloaded.', 'success');
}

/* ---------------- Event bindings ----------------
   This script tag sits at the very end of <body>, so the DOM is
   already parsed by the time this file runs — no need to wait for
   DOMContentLoaded, and waiting on it is a common source of "nothing
   happens" bugs if that event fires before this listener attaches. */
function toggleColumnSort(col){
  if(!col) return;
  if(state.sortColumn === col){
    if(state.sortDirection === 'asc'){
      state.sortDirection = 'desc';
    } else {
      state.sortColumn = null;
      state.sortDirection = 'asc';
    }
  } else {
    state.sortColumn = col;
    state.sortDirection = 'asc';
  }
  applySort();
  state.currentPage = 1;
  renderTable();
}

function initNavigationUX(){
  const navLinksEl = document.getElementById('navLinks');
  const menuToggle = document.getElementById('menuToggle');
  const links = Array.from(document.querySelectorAll('#navLinks a'));

  const setMenuOpen = open => {
    navLinksEl.classList.toggle('nav-open', open);
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  menuToggle.addEventListener('click', () => {
    setMenuOpen(!navLinksEl.classList.contains('nav-open'));
  });

  links.forEach(a => {
    a.addEventListener('click', () => setMenuOpen(false));
  });

  document.addEventListener('keydown', e => {
    if(e.key === 'Escape') setMenuOpen(false);
  });

  if('IntersectionObserver' in window){
    const sections = links
      .map(a => document.querySelector(a.getAttribute('href')))
      .filter(Boolean);
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if(!entry.isIntersecting) return;
        const id = entry.target.getAttribute('id');
        links.forEach(a => a.classList.toggle('active', a.getAttribute('href') === `#${id}`));
      });
    }, { rootMargin: '-35% 0px -55% 0px' });
    sections.forEach(sec => observer.observe(sec));
  }

  const scrollTopBtn = document.getElementById('scrollTopBtn');
  window.addEventListener('scroll', () => {
    scrollTopBtn.classList.toggle('hidden', window.scrollY < 420);
  }, { passive: true });
  scrollTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function initApp(){
  initTheme();
  initNavigationUX();

  const csvFile = document.getElementById('csvFile');

  document.getElementById('uploadBtn').addEventListener('click', () => csvFile.click());
  document.getElementById('loadSampleBtn').addEventListener('click', loadSampleDataset);
  document.getElementById('clearDatasetBtn').addEventListener('click', clearDataset);
  document.getElementById('resetFiltersBtn').addEventListener('click', resetFiltersAndSort);
  document.getElementById('scrollDashboardBtn').addEventListener('click', () => {
    document.getElementById('dashboard').scrollIntoView({ behavior: 'smooth' });
  });

  csvFile.addEventListener('click', function(){ this.value = ''; });
  csvFile.addEventListener('change', function(){ handleFile(this.files[0]); });

  const hero = document.querySelector('.hero');
  const dropOverlay = document.getElementById('dropOverlay');
  let dragDepth = 0;

  document.addEventListener('dragenter', e => {
    if(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')){
      dragDepth++;
      hero.classList.add('drag-active');
      dropOverlay.classList.remove('hidden');
    }
  });
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if(dragDepth === 0){
      hero.classList.remove('drag-active');
      dropOverlay.classList.add('hidden');
    }
  });
  document.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    hero.classList.remove('drag-active');
    dropOverlay.classList.add('hidden');
    if(e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });

  state.rowsPerPage = parseInt(document.getElementById('rowsPerPage').value, 10) || 25;

  document.getElementById('themeToggle').addEventListener('click', toggleTheme);

  document.getElementById('tableSearch').addEventListener('input', function(){
    state.searchTerm = this.value.trim();
    debouncedRecompute();
  });

  document.getElementById('rowsPerPage').addEventListener('change', function(){
    state.rowsPerPage = parseInt(this.value, 10);
    state.currentPage = 1;
    renderTable();
  });

  document.getElementById('prevPageBtn').addEventListener('click', () => {
    if(state.currentPage > 1){ state.currentPage--; renderTable(); }
  });
  document.getElementById('nextPageBtn').addEventListener('click', () => {
    state.currentPage++; renderTable();
  });

  const theadRow = document.getElementById('tableHeadRow');
  theadRow.addEventListener('click', e => {
    const th = e.target.closest('th');
    if(th) toggleColumnSort(th.dataset.col);
  });
  theadRow.addEventListener('keydown', e => {
    if(e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target.closest('th');
    if(th){
      e.preventDefault();
      toggleColumnSort(th.dataset.col);
    }
  });

  document.getElementById('labelColumn').addEventListener('change', function(){
    state.labelColumn = this.value;
    updateChart();
  });

  document.getElementById('chartColumn').addEventListener('change', function(){
    state.chartColumn = this.value;
    updateAnalytics();
    updateChart();
    updateAiSummary();
  });

  document.getElementById('chartType').addEventListener('change', function(){
    state.chartType = this.value;
    updateChart();
  });

  document.getElementById('chartAgg').addEventListener('change', function(){
    state.chartAgg = this.value;
    updateChart();
  });

  document.getElementById('downloadCsvBtn').addEventListener('click', downloadCsv);
  document.getElementById('downloadCsvBtn2').addEventListener('click', downloadCsv);
  document.getElementById('downloadChartBtn').addEventListener('click', downloadChartPng);
  document.getElementById('downloadChartBtn2').addEventListener('click', downloadChartPng);
  document.getElementById('downloadPdfBtn').addEventListener('click', downloadPdfReport);

  console.log('✅ DataVista AI Loaded Successfully');
}

initApp();
