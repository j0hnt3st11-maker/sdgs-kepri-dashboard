(function () {
  let state = {
    source: 'local',
    goals: [],
    opds: [],
    indicators: [],
    programs: [],
    mode: 'opd', // 'public' | 'opd'
    activeUser: 'Bappeda (Admin)',
    progPage: 1,
    progPageSize: 50,
    chartInstance: null
  };

  // --- HELPERS ---
  function parseIdNumber(val) {
    if (val === null || val === undefined) return null;
    let s = String(val).trim();
    if (!s || s === '-' || s.toLowerCase() === 'na' || s.toLowerCase() === 'n/a') return null;
    // Jika rentang (misal "4,62–4,52"), ambil nilai pertama
    if (s.includes('–') || s.includes('-')) {
      const parts = s.split(/[–-]/).map(p => p.trim()).filter(Boolean);
      if (parts.length > 0 && /^\d/.test(parts[0])) s = parts[0];
    }
    // Format angka Indonesia: titik ribuan, koma desimal
    if (s.includes(',') && s.includes('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (s.includes(',')) {
      s = s.replace(',', '.');
    } else if ((s.match(/\./g) || []).length > 1) {
      s = s.replace(/\./g, '');
    }
    const num = parseFloat(s.replace(/[^\d.-]/g, ''));
    return Number.isFinite(num) ? num : null;
  }

  function parsePaguJuta(val) {
    if (!val) return 0;
    let s = String(val).trim();
    if (!s || s === '-') return 0;
    // Contoh: "3.170,6" -> 3170.6
    if (s.includes(',')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Jika hanya titik ribuan seperti "1.450"
      const dotParts = s.split('.');
      if (dotParts.length > 1 && dotParts[dotParts.length - 1].length === 3) {
        s = s.replace(/\./g, '');
      }
    }
    const n = parseFloat(s.replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  function formatRupiahFromJuta(juta) {
    if (juta >= 1_000_000) {
      return `Rp ${(juta / 1_000_000).toFixed(2).replace('.', ',')} Triliun`;
    }
    if (juta >= 1_000) {
      return `Rp ${(juta / 1_000).toFixed(1).replace('.', ',')} Miliar`;
    }
    return `Rp ${juta.toFixed(1).replace('.', ',')} Juta`;
  }

  function computeTrendStatus(ind) {
    const v24 = parseIdNumber(ind.y2024);
    const v25 = parseIdNumber(ind.y2025_baseline);
    const t26 = parseIdNumber(ind.t2026);
    const t30 = parseIdNumber(ind.t2030);
    const r26 = parseIdNumber(ind.real2026);

    const current = r26 !== null ? r26 : v25;
    if (current === null || t30 === null) {
      return { label: 'Data Parsial', cls: 'bg-slate-100 text-slate-600' };
    }

    // Cek arah target (naik atau turun, misal kemiskinan/stunting targetnya turun)
    const targetIsLower = t30 < current && (t26 === null || t26 <= current);
    const prev = v24 !== null ? v24 : current;

    if (r26 !== null && t26 !== null) {
      const achieved = targetIsLower ? r26 <= t26 : r26 >= t26;
      if (achieved) return { label: 'On-Track', cls: 'bg-emerald-100 text-emerald-800' };
      return { label: 'Perlu Percepatan', cls: 'bg-amber-100 text-amber-800' };
    }

    if (v24 !== null && v25 !== null) {
      const improving = targetIsLower ? v25 <= v24 : v25 >= v24;
      if (improving) return { label: 'On-Track', cls: 'bg-emerald-100 text-emerald-800' };
      return { label: 'Off-Track', cls: 'bg-rose-100 text-rose-800' };
    }

    return { label: 'On-Track', cls: 'bg-emerald-100 text-emerald-800' };
  }

  function escHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --- INITIALIZATION ---
  async function init() {
    const cfg = window.SDGS_DB.getConfig();
    state.activeUser = cfg.simOpd || 'Bappeda (Admin)';

    const loaded = await window.SDGS_DB.loadDashboardData();
    state.source = loaded.source;
    state.goals = loaded.goals;
    state.opds = loaded.opds;
    state.indicators = loaded.indicators;
    state.programs = loaded.programs;

    updateConnectionBadge();
    populateFilterOptions();
    bindEvents();
    renderAll();
  }

  function updateConnectionBadge() {
    const badge = document.getElementById('db-status-badge');
    if (state.source === 'supabase') {
      badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-teal-50 text-teal-700 border border-teal-200';
      badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-teal-500"></span><span>Supabase Live DB</span>';
    } else {
      badge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200';
      badge.innerHTML = '<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>Data Revisi Lokal (Siap Supabase)</span>';
    }
    document.getElementById('active-user-label').textContent = state.activeUser;
    document.getElementById('form-active-opd').textContent = state.activeUser;
  }

  function populateFilterOptions() {
    const goalSelects = [document.getElementById('filter-goal'), document.getElementById('filter-prog-goal')];
    goalSelects.forEach(sel => {
      sel.innerHTML = '<option value="ALL">Semua Tujuan SDGs (1–17)</option>';
      state.goals.forEach(g => {
        sel.innerHTML += `<option value="${g.id}">Tujuan ${g.id}: ${escHtml(g.title)}</option>`;
      });
    });

    const opdSelects = [document.getElementById('filter-ind-opd'), document.getElementById('filter-prog-opd')];
    const allOpds = Array.from(new Set([
      ...state.opds,
      ...state.programs.map(p => p.opd).filter(Boolean)
    ])).sort();

    opdSelects.forEach(sel => {
      sel.innerHTML = '<option value="ALL">Semua OPD</option>';
      allOpds.forEach(o => {
        sel.innerHTML += `<option value="${escHtml(o)}">${escHtml(o)}</option>`;
      });
    });

    const simSel = document.getElementById('sim-opd-select');
    simSel.innerHTML = '<option value="Bappeda (Admin)">Bappeda (Admin / Verifikator)</option>';
    state.opds.forEach(o => {
      if (!o.toLowerCase().includes('bappeda')) {
        simSel.innerHTML += `<option value="${escHtml(o)}">PIC ${escHtml(o)}</option>`;
      }
    });
    simSel.value = state.activeUser;
  }

  // --- RENDERING ---
  function renderAll() {
    renderOverview();
    renderIndicatorsTable();
    renderProgramsTable();
    renderOpdMonitor();
    renderInputForm();
    renderVerificationQueue();
  }

  function renderOverview() {
    const totalInd = state.indicators.length;
    let onTrackCount = 0;
    let offTrackList = [];

    state.indicators.forEach(ind => {
      const tr = computeTrendStatus(ind);
      if (tr.label === 'On-Track') onTrackCount++;
      if (tr.label === 'Off-Track' || tr.label === 'Perlu Percepatan') {
        offTrackList.push(ind);
      }
    });

    const onTrackPct = totalInd ? ((onTrackCount / totalInd) * 100).toFixed(1) : '0';

    // Hitung kepatuhan OPD (punya indikator & punya sub-kegiatan Matriks 2b)
    const opdComplete = state.opds.filter(opd => {
      const hasInd = state.indicators.some(i => i.opd === opd);
      const hasProg = state.programs.some(p => (p.opd || '').toLowerCase().includes(opd.toLowerCase()));
      return hasInd && hasProg;
    }).length;

    // Total Pagu 2026-2030
    let totalPaguJuta = 0;
    state.programs.forEach(p => {
      totalPaguJuta += parsePaguJuta(p.pagu_2026) + parsePaguJuta(p.pagu_2027) +
        parsePaguJuta(p.pagu_2028) + parsePaguJuta(p.pagu_2029) + parsePaguJuta(p.pagu_2030);
    });

    document.getElementById('kpi-total-indicators').textContent = totalInd;
    document.getElementById('kpi-ontrack').textContent = `${onTrackPct}%`;
    document.getElementById('kpi-ontrack-sub').textContent = `${onTrackCount} On-Track • ${offTrackList.length} Perlu Perhatian`;
    document.getElementById('kpi-opd-compliance').textContent = `${opdComplete} / ${state.opds.length}`;
    document.getElementById('kpi-opd-sub').textContent = `${state.opds.length} OPD aktif di RAD Revisi`;
    document.getElementById('kpi-total-programs').textContent = state.programs.length;
    document.getElementById('kpi-total-budget').textContent = `Total Pagu: ${formatRupiahFromJuta(totalPaguJuta)}`;

    // AI Early Warning Summary
    const provisionalCount = state.indicators.filter(i => i.is_provisional).length;
    const sdg14Count = state.indicators.filter(i => i.goal_id === 14).length;
    const sdg14Prog = state.programs.filter(p => p.goal_id === 14).length;

    const insightsEl = document.getElementById('overview-ai-insights');
    insightsEl.innerHTML = `
      <li class="flex gap-2"><span>🔴</span><span><strong>${offTrackList.length} Indikator Perlu Perhatian:</strong> Terdeteksi tren stagnan/menurun pada beberapa indikator (contoh: <em>${escHtml(offTrackList[0]?.name || '-')}</em>).</span></li>
      <li class="flex gap-2"><span>🌊</span><span><strong>Sorotan Ekonomi Biru (SDG 14):</strong> Terdapat ${sdg14Count} indikator kelautan didukung ${sdg14Prog} sub-kegiatan strategis Provinsi Kepri.</span></li>
      <li class="flex gap-2"><span>⏳</span><span><strong>Status Data Sementara:</strong> Saat ini ada <strong>${provisionalCount}</strong> indikator bertanda data sementara (tahun sebelumnya) & <strong>${state.indicators.filter(i => i.verification_status === 'Menunggu Verifikasi').length}</strong> menunggu verifikasi Bappeda.</span></li>
    `;

    renderOverviewChart();
    renderGoalsGrid();
  }

  function renderOverviewChart() {
    const pokja = document.getElementById('overview-pokja-filter').value;
    const year = document.getElementById('overview-year-filter').value;
    const filteredGoals = pokja === 'ALL' ? state.goals : state.goals.filter(g => g.pokja === pokja);

    const hasVal = v => {
      const s = String(v || '').trim();
      return s !== '' && s !== '-' && s !== '0' && s.toLowerCase() !== 'na';
    };

    const labels = filteredGoals.map(g => `SDG ${g.id}`);
    const indCounts = filteredGoals.map(g =>
      state.indicators.filter(i => {
        if (i.goal_id !== g.id) return false;
        if (year === 'ALL') return true;
        return hasVal(i[`t${year}`]);
      }).length
    );
    const progCounts = filteredGoals.map(g =>
      state.programs.filter(p => {
        if (p.goal_id !== g.id) return false;
        if (year === 'ALL') return true;
        return hasVal(p[`target_${year}`]) || parsePaguJuta(p[`pagu_${year}`]) > 0;
      }).length
    );

    const ctx = document.getElementById('overviewGoalsChart').getContext('2d');
    if (state.chartInstance) state.chartInstance.destroy();

    state.chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Jumlah Indikator (Matriks 1)',
            data: indCounts,
            backgroundColor: filteredGoals.map(g => g.color),
            borderRadius: 4
          },
          {
            label: 'Sub-Kegiatan Pendukung (Matriks 2b)',
            data: progCounts,
            backgroundColor: '#19486A',
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
          x: { grid: { display: false } }
        }
      }
    });
  }

  function renderGoalsGrid() {
    const grid = document.getElementById('sdg-goals-grid');
    grid.innerHTML = state.goals.map(g => {
      const countInd = state.indicators.filter(i => i.goal_id === g.id).length;
      const countProg = state.programs.filter(p => p.goal_id === g.id).length;
      return `
        <button data-goal-jump="${g.id}" class="sdg-card text-left rounded-xl border border-slate-200 p-3 bg-white hover:border-teal-400">
          <div class="flex items-center justify-between mb-2">
            <span class="w-7 h-7 rounded-lg text-white font-bold text-xs flex items-center justify-center" style="background:${g.color}">${g.id}</span>
            <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${g.pokja}</span>
          </div>
          <div class="font-semibold text-xs text-slate-900 line-clamp-2 min-h-[32px]">${escHtml(g.title)}</div>
          <div class="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>${countInd} Ind.</span>
            <span class="text-teal-700 font-semibold">${countProg} Keg.</span>
          </div>
        </button>
      `;
    }).join('');
  }

  function getIndicatorYearVal(ind, yr) {
    if (yr === '2022') return ind.y2022;
    if (yr === '2023') return ind.y2023;
    if (yr === '2024') return ind.y2024;
    if (yr === '2025') return ind.y2025_baseline;
    return ind[`t${yr}`];
  }

  function renderIndicatorsTable() {
    const yearVal = document.getElementById('filter-ind-year').value;
    const goalVal = document.getElementById('filter-goal').value;
    const opdVal = document.getElementById('filter-ind-opd').value;
    const statusVal = document.getElementById('filter-ind-status').value;
    const q = document.getElementById('search-indicator').value.trim().toLowerCase();

    const activeYr = yearVal === 'ALL' ? '2026' : yearVal;
    document.getElementById('th-ind-year-col').textContent = Number(activeYr) <= 2025
      ? `Capaian ${activeYr}`
      : `Target ${activeYr}`;

    const rows = state.indicators.filter(ind => {
      if (goalVal !== 'ALL' && String(ind.goal_id) !== goalVal) return false;
      if (opdVal !== 'ALL' && ind.opd !== opdVal) return false;
      if (yearVal !== 'ALL') {
        const v = String(getIndicatorYearVal(ind, yearVal) || '').trim();
        if (v === '' || v === '-' || v.toLowerCase() === 'na') return false;
      }
      if (statusVal === 'PROVISIONAL' && !ind.is_provisional) return false;
      if (statusVal !== 'ALL' && statusVal !== 'PROVISIONAL' && ind.verification_status !== statusVal) return false;
      if (q && !ind.name.toLowerCase().includes(q) && !ind.code.toLowerCase().includes(q) && !ind.opd.toLowerCase().includes(q)) return false;
      return true;
    });

    const tbody = document.getElementById('indicators-table-body');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-500">Tidak ada indikator yang cocok dengan filter.</td></tr>';
      return;
    }

    tbody.innerHTML = rows.map(ind => {
      const tr = computeTrendStatus(ind);
      const verBadge = ind.verification_status === 'Terverifikasi'
        ? '<span class="badge-verified px-2 py-0.5 rounded-full text-[10px] font-semibold">Terverifikasi</span>'
        : ind.verification_status === 'Menunggu Verifikasi'
          ? '<span class="badge-pending px-2 py-0.5 rounded-full text-[10px] font-semibold">Menunggu Verifikasi</span>'
          : '<span class="badge-revision px-2 py-0.5 rounded-full text-[10px] font-semibold">Perlu Revisi</span>';

      const provBadge = ind.is_provisional
        ? '<span class="badge-provisional px-2 py-0.5 rounded-full text-[10px] font-semibold ml-1">Data Sementara</span>'
        : '';

      return `
        <tr class="hover:bg-slate-50/80">
          <td class="px-4 py-3 whitespace-nowrap">
            <span class="font-bold text-slate-900">SDG ${ind.goal_id}</span>
            <div class="text-[11px] text-slate-500 font-mono">${escHtml(ind.code)}</div>
          </td>
          <td class="px-4 py-3 max-w-md">
            <div class="font-medium text-slate-800">${escHtml(ind.name)}</div>
            ${ind.real2026 ? `<div class="text-[11px] text-teal-700 font-semibold mt-0.5">Realisasi 2026: ${escHtml(ind.real2026)}</div>` : ''}
          </td>
          <td class="px-4 py-3 text-slate-700 font-medium">${escHtml(ind.opd)}</td>
          <td class="px-4 py-3 text-center text-slate-600">${escHtml(ind.y2024)}</td>
          <td class="px-4 py-3 text-center font-semibold text-slate-800">${escHtml(ind.y2025_baseline)}</td>
          <td class="px-4 py-3 text-center text-teal-700 font-semibold">${escHtml(getIndicatorYearVal(ind, activeYr) || '-')}</td>
          <td class="px-4 py-3 text-center font-bold text-slate-900">${escHtml(ind.t2030)}</td>
          <td class="px-4 py-3 whitespace-nowrap space-y-1">
            <div><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${tr.cls}">${tr.label}</span></div>
            <div>${verBadge}${provBadge}</div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderProgramsTable() {
    const yearVal = document.getElementById('filter-prog-year').value;
    const goalVal = document.getElementById('filter-prog-goal').value;
    const opdVal = document.getElementById('filter-prog-opd').value;
    const q = document.getElementById('search-program').value.trim().toLowerCase();

    const activeYr = yearVal === 'ALL' ? '2026' : yearVal;
    document.getElementById('th-prog-target').textContent = `Target ${activeYr}`;
    document.getElementById('th-prog-pagu').textContent = `Pagu ${activeYr} (Rp Juta)`;

    const filtered = state.programs.filter(p => {
      if (goalVal !== 'ALL' && String(p.goal_id) !== goalVal) return false;
      if (opdVal !== 'ALL' && (p.opd || '') !== opdVal) return false;
      if (yearVal !== 'ALL') {
        const t = String(p[`target_${yearVal}`] || '').trim();
        const pg = parsePaguJuta(p[`pagu_${yearVal}`]);
        if ((t === '' || t === '-') && pg <= 0) return false;
      }
      if (q && !(p.subkegiatan_name || '').toLowerCase().includes(q) &&
        !(p.program_name || '').toLowerCase().includes(q) &&
        !(p.subkegiatan_code || '').toLowerCase().includes(q) &&
        !(p.indicator_code || '').toLowerCase().includes(q)) return false;
      return true;
    });

    let sumPagu = 0;
    filtered.forEach(p => {
      if (yearVal === 'ALL') {
        sumPagu += parsePaguJuta(p.pagu_2026) + parsePaguJuta(p.pagu_2027) +
          parsePaguJuta(p.pagu_2028) + parsePaguJuta(p.pagu_2029) + parsePaguJuta(p.pagu_2030);
      } else {
        sumPagu += parsePaguJuta(p[`pagu_${yearVal}`]);
      }
    });

    const yrLabel = yearVal === 'ALL' ? '2026–2030' : yearVal;
    document.getElementById('program-summary-pill').textContent = `${filtered.length} Sub-Kegiatan (${yrLabel}) • ${formatRupiahFromJuta(sumPagu)}`;

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.progPageSize));
    if (state.progPage > totalPages) state.progPage = totalPages;
    const start = (state.progPage - 1) * state.progPageSize;
    const slice = filtered.slice(start, start + state.progPageSize);

    document.getElementById('programs-page-info').textContent = `Halaman ${state.progPage} dari ${totalPages} (${filtered.length} sub-kegiatan)`;

    const tbody = document.getElementById('programs-table-body');
    if (slice.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-500">Tidak ada sub-kegiatan yang cocok.</td></tr>';
      return;
    }

    tbody.innerHTML = slice.map(p => {
      const tot = parsePaguJuta(p.pagu_2026) + parsePaguJuta(p.pagu_2027) +
        parsePaguJuta(p.pagu_2028) + parsePaguJuta(p.pagu_2029) + parsePaguJuta(p.pagu_2030);
      return `
        <tr class="hover:bg-slate-50/80">
          <td class="px-4 py-3 whitespace-nowrap">
            <span class="font-bold text-slate-900">SDG ${p.goal_id}</span>
            <div class="text-[11px] text-teal-700 font-mono">${escHtml(p.indicator_code || '-')}</div>
          </td>
          <td class="px-4 py-3 max-w-md">
            <div class="text-[10px] font-mono text-slate-400">${escHtml(p.subkegiatan_code)}</div>
            <div class="font-semibold text-slate-800">${escHtml(p.subkegiatan_name)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">Program: ${escHtml(p.program_name)}</div>
          </td>
          <td class="px-4 py-3 font-medium text-slate-700">${escHtml(p.opd || '-')}</td>
          <td class="px-4 py-3 text-slate-700">${escHtml(p[`target_${activeYr}`] || '-')} ${escHtml(p.satuan)}</td>
          <td class="px-4 py-3 text-right font-mono text-slate-700">${escHtml(p[`pagu_${activeYr}`] || '0')}</td>
          <td class="px-4 py-3 text-right font-semibold text-slate-900">${formatRupiahFromJuta(tot)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderOpdMonitor() {
    const yearVal = document.getElementById('filter-opd-year').value;
    document.getElementById('th-opd-pagu').textContent = yearVal === 'ALL'
      ? 'Indikatif Pagu 2026–2030'
      : `Indikatif Pagu ${yearVal}`;

    const tbody = document.getElementById('opd-monitor-body');
    tbody.innerHTML = state.opds.map(opd => {
      const inds = state.indicators.filter(i => {
        if (i.opd !== opd) return false;
        if (yearVal === 'ALL') return true;
        const v = String(i[`t${yearVal}`] || '').trim();
        return v !== '' && v !== '-';
      });
      const prov = inds.filter(i => i.is_provisional).length;
      const progs = state.programs.filter(p => {
        if (!(p.opd || '').toLowerCase().includes(opd.toLowerCase())) return false;
        if (yearVal === 'ALL') return true;
        const t = String(p[`target_${yearVal}`] || '').trim();
        return (t !== '' && t !== '-') || parsePaguJuta(p[`pagu_${yearVal}`]) > 0;
      });
      let pagu = 0;
      progs.forEach(p => {
        if (yearVal === 'ALL') {
          pagu += parsePaguJuta(p.pagu_2026) + parsePaguJuta(p.pagu_2027) +
            parsePaguJuta(p.pagu_2028) + parsePaguJuta(p.pagu_2029) + parsePaguJuta(p.pagu_2030);
        } else {
          pagu += parsePaguJuta(p[`pagu_${yearVal}`]);
        }
      });
      const pct = (inds.length > 0 && progs.length > 0) ? 100 : (inds.length > 0 ? 60 : 0);

      return `
        <tr class="hover:bg-slate-50/80">
          <td class="px-4 py-3 font-semibold text-slate-800">${escHtml(opd)}</td>
          <td class="px-4 py-3 text-center font-bold">${inds.length}</td>
          <td class="px-4 py-3 text-center">${prov > 0 ? `<span class="badge-provisional px-2 py-0.5 rounded-full text-[10px] font-semibold">${prov}</span>` : '0'}</td>
          <td class="px-4 py-3 text-center font-semibold text-teal-700">${progs.length}</td>
          <td class="px-4 py-3 text-right font-medium text-slate-700">${formatRupiahFromJuta(pagu)}</td>
          <td class="px-4 py-3 w-40">
            <div class="flex items-center gap-2">
              <div class="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full ${pct === 100 ? 'bg-emerald-500' : 'bg-amber-500'}" style="width:${pct}%"></div>
              </div>
              <span class="text-[11px] font-semibold text-slate-600">${pct}%</span>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderInputForm() {
    const sel = document.getElementById('input-indicator-select');
    const isAdmin = state.activeUser.includes('Bappeda');
    const opdName = state.activeUser.replace(/^PIC\s+/, '');
    const myInds = isAdmin ? state.indicators : state.indicators.filter(i => i.opd === opdName);

    sel.innerHTML = myInds.map(i => `<option value="${i.id}">[SDG ${i.goal_id}] ${escHtml(i.code)} — ${escHtml(i.name)} (${escHtml(i.opd)})</option>`).join('');
    syncSelectedIndicatorFields();
  }

  function syncSelectedIndicatorFields() {
    const id = document.getElementById('input-indicator-select').value;
    const ind = state.indicators.find(i => i.id === id);
    if (!ind) return;
    document.getElementById('input-base-2025').value = ind.y2025_baseline || '-';
    document.getElementById('input-target-2026').value = ind.t2026 || '-';
    document.getElementById('input-real-2026').value = ind.real2026 || '';
    document.getElementById('input-is-provisional').checked = !!ind.is_provisional;
  }

  function renderVerificationQueue() {
    const qEl = document.getElementById('verification-queue');
    const pending = state.indicators.filter(i => i.verification_status !== 'Terverifikasi');

    if (pending.length === 0) {
      qEl.innerHTML = '<div class="text-xs text-slate-500 bg-slate-50 rounded-lg p-4 text-center">Semua data indikator saat ini berstatus <strong>Terverifikasi</strong>. Input baru dari OPD akan muncul di sini.</div>';
      return;
    }

    qEl.innerHTML = pending.map(ind => `
      <div class="border border-slate-200 rounded-lg p-3 space-y-2 text-xs bg-slate-50">
        <div class="flex items-center justify-between">
          <span class="font-bold text-slate-900">${escHtml(ind.opd)}</span>
          <span class="badge-pending px-2 py-0.5 rounded-full text-[10px] font-semibold">${escHtml(ind.verification_status)}</span>
        </div>
        <div class="text-slate-700 font-medium">${escHtml(ind.code)} — ${escHtml(ind.name)}</div>
        <div class="text-[11px] text-slate-600">Realisasi 2026: <strong>${escHtml(ind.real2026 || '-')}</strong> ${ind.is_provisional ? '<span class="badge-provisional px-1.5 py-0.5 rounded text-[10px]">Data Sementara</span>' : ''}</div>
        <div class="flex gap-2 pt-1">
          <button data-verify-id="${ind.id}" data-action="Terverifikasi" class="flex-1 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Setujui</button>
          <button data-verify-id="${ind.id}" data-action="Perlu Revisi" class="flex-1 py-1.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-800 font-semibold">Minta Revisi</button>
        </div>
      </div>
    `).join('');
  }

  // --- AI ANALYTICS ENGINE ---
  async function handleAiQuestion(question) {
    const aiYear = document.getElementById('filter-ai-year').value;
    const hist = document.getElementById('ai-chat-history');
    const yrBadge = aiYear === 'ALL' ? '2026–2030' : `Tahun ${aiYear}`;
    hist.innerHTML += `<div class="bg-[#0f2942] text-white rounded-lg p-3 ml-auto max-w-xl"><div class="text-[10px] text-sky-200 mb-0.5">Fokus: ${yrBadge}</div>${escHtml(question)}</div>`;
    const loadingId = 'ai-load-' + Date.now();
    hist.innerHTML += `<div id="${loadingId}" class="bg-white border border-slate-200 rounded-lg p-3 max-w-3xl text-slate-500">Menganalisa data RAD SDGs Kepri (${yrBadge})...</div>`;
    hist.scrollTop = hist.scrollHeight;

    // 1. Coba panggil Vercel Serverless /api/ai (Gemini API) jika tersedia
    let answerHtml = '';
    try {
      const resp = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          year: aiYear,
          summary: {
            total_indicators: state.indicators.length,
            total_programs: state.programs.length,
            opds: state.opds,
            sample_critical: state.indicators.filter(i => computeTrendStatus(i).label !== 'On-Track').slice(0, 10)
          }
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.answer) {
          answerHtml = `<div class="font-semibold text-teal-700 mb-1">Gemini AI Analis (${yrBadge})</div><div class="text-slate-700 whitespace-pre-line">${escHtml(data.answer)}</div>`;
        }
      }
    } catch {
      // Fallback ke mesin lokal di bawah
    }

    // 2. Fallback Mesin Analisa Lokal Berbasis Data Asli
    if (!answerHtml) {
      answerHtml = buildLocalAiAnswer(question, aiYear);
    }

    document.getElementById(loadingId).innerHTML = answerHtml;
    hist.scrollTop = hist.scrollHeight;
  }

  function buildLocalAiAnswer(q, aiYear = 'ALL') {
    const low = q.toLowerCase();
    const yrLabel = aiYear === 'ALL' ? '2026–2030' : aiYear;
    if (low.includes('off-track') || low.includes('kritis') || low.includes('perhatian')) {
      const crit = state.indicators.filter(i => {
        const l = computeTrendStatus(i).label;
        return l === 'Off-Track' || l === 'Perlu Percepatan';
      });
      const targetKey = aiYear === 'ALL' ? 't2030' : `t${aiYear}`;
      const top = crit.slice(0, 6).map(i => `<li><strong>[${escHtml(i.code)}] ${escHtml(i.name)}</strong> (${escHtml(i.opd)}) — 2024: ${escHtml(i.y2024)} → 2025: ${escHtml(i.y2025_baseline)} (Target ${yrLabel === '2026–2030' ? '2030' : yrLabel}: ${escHtml(i[targetKey] || '-')})</li>`).join('');
      return `<div class="font-semibold text-teal-700 mb-1">Analisa Tren Lokal (${yrLabel})</div>
        <p class="mb-2">Ditemukan <strong>${crit.length} indikator</strong> yang memerlukan perhatian/percepatan:</p>
        <ul class="list-disc pl-4 space-y-1">${top}</ul>`;
    }

    if (low.includes('biru') || low.includes('14') || low.includes('laut')) {
      const inds = state.indicators.filter(i => i.goal_id === 14);
      const progs = state.programs.filter(p => p.goal_id === 14);
      const targetKey = aiYear === 'ALL' ? 't2030' : `t${aiYear}`;
      return `<div class="font-semibold text-teal-700 mb-1">Fokus Ekonomi Biru (Tujuan 14 — ${yrLabel})</div>
        <p class="mb-2">Terdapat <strong>${inds.length} indikator</strong> dan <strong>${progs.length} sub-kegiatan</strong> pendukung (terutama diampu DKP & DLHK).</p>
        <ul class="list-disc pl-4 space-y-1">${inds.map(i => `<li><strong>${escHtml(i.code)}</strong>: ${escHtml(i.name)} (Baseline 2025: ${escHtml(i.y2025_baseline)}, Target ${yrLabel === '2026–2030' ? '2030' : yrLabel}: ${escHtml(i[targetKey] || '-')})</li>`).join('')}</ul>`;
    }

    if (low.includes('anggaran') || low.includes('pagu') || low.includes('opd')) {
      const map = {};
      state.programs.forEach(p => {
        const k = p.opd || 'Lainnya';
        const tot = aiYear === 'ALL'
          ? (parsePaguJuta(p.pagu_2026) + parsePaguJuta(p.pagu_2027) + parsePaguJuta(p.pagu_2028) + parsePaguJuta(p.pagu_2029) + parsePaguJuta(p.pagu_2030))
          : parsePaguJuta(p[`pagu_${aiYear}`]);
        map[k] = (map[k] || 0) + tot;
      });
      const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 5);
      return `<div class="font-semibold text-teal-700 mb-1">Top 5 OPD Berdasarkan Pagu Indikatif ${yrLabel} (Matriks 2b)</div>
        <ol class="list-decimal pl-4 space-y-1">${sorted.map(([opd, val]) => `<li><strong>${escHtml(opd)}</strong>: ${formatRupiahFromJuta(val)}</li>`).join('')}</ol>`;
    }

    // Pencarian kata kunci umum pada indikator & program
    const keywords = low.split(/\s+/).filter(w => w.length > 3);
    const matchedInds = state.indicators.filter(i => keywords.some(k => i.name.toLowerCase().includes(k) || i.opd.toLowerCase().includes(k))).slice(0, 5);
    const matchedProgs = state.programs.filter(p => keywords.some(k => (p.subkegiatan_name || '').toLowerCase().includes(k))).slice(0, 4);

    if (matchedInds.length > 0 || matchedProgs.length > 0) {
      return `<div class="font-semibold text-teal-700 mb-1">Hasil Pencarian Cerdas Data RAD Kepri</div>
        ${matchedInds.length ? `<div class="font-semibold mt-1">Indikator Terkait:</div><ul class="list-disc pl-4 space-y-1">${matchedInds.map(i => `<li>[SDG ${i.goal_id}] ${escHtml(i.name)} (${escHtml(i.opd)}) — Target 2030: <strong>${escHtml(i.t2030)}</strong></li>`).join('')}</ul>` : ''}
        ${matchedProgs.length ? `<div class="font-semibold mt-2">Sub-Kegiatan Pendukung:</div><ul class="list-disc pl-4 space-y-1">${matchedProgs.map(p => `<li>${escHtml(p.subkegiatan_name)} (${escHtml(p.opd)})</li>`).join('')}</ul>` : ''}`;
    }

    return `<div class="font-semibold text-teal-700 mb-1">Ringkasan Data RAD Kepri</div>
      <p>Saat ini tersedia <strong>${state.indicators.length} indikator</strong> dari <strong>${state.opds.length} OPD</strong> dan <strong>${state.programs.length} sub-kegiatan</strong> Matriks 2b. Coba sebutkan kata kunci spesifik seperti <em>"kemiskinan"</em>, <em>"stunting"</em>, <em>"kelautan"</em>, atau <em>"anggaran OPD"</em>.</p>`;
  }

  // --- EVENTS ---
  function switchTab(tabId) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    document.getElementById('tab-' + tabId).classList.remove('hidden');
    document.querySelectorAll('.sidebar-link').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tabId);
    });
  }

  function bindEvents() {
    document.querySelectorAll('.sidebar-link').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        switchTab(btn.dataset.tab);
      });
    });

    document.getElementById('sdg-goals-grid').addEventListener('click', e => {
      const card = e.target.closest('[data-goal-jump]');
      if (!card) return;
      document.getElementById('filter-goal').value = card.dataset.goalJump;
      renderIndicatorsTable();
      switchTab('goals');
    });

    document.getElementById('overview-pokja-filter').addEventListener('change', renderOverviewChart);
    document.getElementById('overview-year-filter').addEventListener('change', renderOverviewChart);
    ['filter-ind-year', 'filter-goal', 'filter-ind-opd', 'filter-ind-status'].forEach(id => {
      document.getElementById(id).addEventListener('change', renderIndicatorsTable);
    });
    document.getElementById('search-indicator').addEventListener('input', renderIndicatorsTable);

    ['filter-prog-year', 'filter-prog-goal', 'filter-prog-opd'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => { state.progPage = 1; renderProgramsTable(); });
    });
    document.getElementById('filter-opd-year').addEventListener('change', renderOpdMonitor);
    document.getElementById('search-program').addEventListener('input', () => { state.progPage = 1; renderProgramsTable(); });

    document.getElementById('btn-prog-prev').addEventListener('click', () => {
      if (state.progPage > 1) { state.progPage--; renderProgramsTable(); }
    });
    document.getElementById('btn-prog-next').addEventListener('click', () => {
      state.progPage++; renderProgramsTable();
    });

    // Mode Publik vs OPD
    document.getElementById('mode-public').addEventListener('click', () => {
      state.mode = 'public';
      document.getElementById('mode-public').className = 'px-3 py-1 rounded-md bg-white text-slate-900 shadow-sm font-semibold transition';
      document.getElementById('mode-opd').className = 'px-3 py-1 rounded-md text-slate-600 hover:text-slate-900 transition';
      document.querySelectorAll('.opd-only-nav').forEach(el => el.classList.add('hidden'));
      switchTab('overview');
    });
    document.getElementById('mode-opd').addEventListener('click', () => {
      state.mode = 'opd';
      document.getElementById('mode-opd').className = 'px-3 py-1 rounded-md bg-white text-slate-900 shadow-sm font-semibold transition';
      document.getElementById('mode-public').className = 'px-3 py-1 rounded-md text-slate-600 hover:text-slate-900 transition';
      document.querySelectorAll('.opd-only-nav').forEach(el => el.classList.remove('hidden'));
    });

    // Input OPD Form
    document.getElementById('input-indicator-select').addEventListener('change', syncSelectedIndicatorFields);
    document.getElementById('form-opd-indicator').addEventListener('submit', async e => {
      e.preventDefault();
      const id = document.getElementById('input-indicator-select').value;
      const real2026 = document.getElementById('input-real-2026').value.trim();
      const isProv = document.getElementById('input-is-provisional').checked;
      const patch = {
        real2026,
        is_provisional: isProv,
        verification_status: 'Menunggu Verifikasi'
      };
      await window.SDGS_DB.updateIndicatorProgress(id, patch, state.activeUser);
      const idx = state.indicators.findIndex(i => i.id === id);
      if (idx >= 0) state.indicators[idx] = { ...state.indicators[idx], ...patch };
      renderAll();
      alert('Data berhasil disimpan & dikirim ke antrean verifikasi Bappeda!');
    });

    // Verifikasi Bappeda
    document.getElementById('verification-queue').addEventListener('click', async e => {
      const btn = e.target.closest('[data-verify-id]');
      if (!btn) return;
      const id = btn.dataset.verifyId;
      const status = btn.dataset.action;
      const ind = state.indicators.find(i => i.id === id);
      if (!ind) return;
      const patch = {
        real2026: ind.real2026,
        is_provisional: ind.is_provisional,
        verification_status: status
      };
      await window.SDGS_DB.updateIndicatorProgress(id, patch, state.activeUser);
      ind.verification_status = status;
      renderAll();
    });

    // Quick AI & Chat AI
    const btnQuickAi = document.getElementById('btn-quick-ai');
    if (btnQuickAi) {
      btnQuickAi.addEventListener('click', () => {
        const q = document.getElementById('quick-ai-input').value.trim();
        if (!q) return;
        switchTab('ai-analytics');
        handleAiQuestion(q);
        document.getElementById('quick-ai-input').value = '';
      });
    }
    document.getElementById('form-ai-chat').addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('ai-chat-input');
      const q = inp.value.trim();
      if (!q) return;
      inp.value = '';
      handleAiQuestion(q);
    });
    document.querySelectorAll('.ai-preset-btn').forEach(b => {
      b.addEventListener('click', () => handleAiQuestion(b.dataset.q));
    });

    // Modal Config
    const modal = document.getElementById('modal-config');
    const openModal = () => {
      const cfg = window.SDGS_DB.getConfig();
      document.getElementById('cfg-supabase-url').value = cfg.url;
      document.getElementById('cfg-supabase-key').value = cfg.anonKey;
      document.getElementById('sim-opd-select').value = state.activeUser;
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    };
    document.getElementById('btn-open-config').addEventListener('click', openModal);
    document.getElementById('active-user-pill').addEventListener('click', openModal);
    document.getElementById('btn-close-config').addEventListener('click', () => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    });
    document.getElementById('btn-save-config').addEventListener('click', async () => {
      const cfg = {
        url: document.getElementById('cfg-supabase-url').value.trim(),
        anonKey: document.getElementById('cfg-supabase-key').value.trim(),
        simOpd: document.getElementById('sim-opd-select').value
      };
      window.SDGS_DB.saveConfig(cfg);
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      await init();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
