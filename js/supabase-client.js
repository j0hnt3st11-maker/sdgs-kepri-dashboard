/**
 * Supabase Client Wrapper untuk Dashboard SDGs Provinsi Kepulauan Riau.
 * Otomatis beralih antara Mode Live Supabase (jika URL & Anon Key diisi)
 * dan Mode Lokal/Demo (menggunakan data ekstraksi RAD TPB Kepri Revisi).
 */
(function () {
  const STORAGE_CFG = 'sdgs_kepri_supabase_cfg';
  const STORAGE_OVERRIDES = 'sdgs_kepri_local_overrides';

  const DEFAULT_URL = 'https://mzcyrxamybptgprovybe.supabase.co';
  const DEFAULT_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im16Y3lyeGFteWJwdGdwcm92eWJlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMTc0MzEsImV4cCI6MjExMjg5MzQzMX0.aSDnDnrk0UG-IEGh-7UM-a_CwQR0tm-ZVCHLhq15hNc';

  function getConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_CFG) || '{}');
      return {
        url: saved.url || DEFAULT_URL,
        anonKey: saved.anonKey || DEFAULT_ANON_KEY,
        simOpd: saved.simOpd || 'Bappeda (Admin)'
      };
    } catch {
      return { url: DEFAULT_URL, anonKey: DEFAULT_ANON_KEY, simOpd: 'Bappeda (Admin)' };
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(STORAGE_CFG, JSON.stringify(cfg));
  }

  function getClient() {
    const cfg = getConfig();
    if (cfg.url && cfg.anonKey && window.supabase) {
      return window.supabase.createClient(cfg.url, cfg.anonKey);
    }
    return null;
  }

  function getLocalOverrides() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_OVERRIDES) || '{}');
    } catch {
      return {};
    }
  }

  function saveLocalOverride(indicatorId, patch) {
    const all = getLocalOverrides();
    all[indicatorId] = { ...(all[indicatorId] || {}), ...patch, updated_at: new Date().toISOString() };
    localStorage.setItem(STORAGE_OVERRIDES, JSON.stringify(all));
  }

  async function loadDashboardData() {
    const base = window.SDGS_DATA;
    const client = getClient();

    if (client) {
      try {
        const [{ data: inds, error: e1 }, { data: progs, error: e2 }] = await Promise.all([
          client.from('indicators').select('*').order('id'),
          client.from('programs_matrik2b').select('*').order('id')
        ]);

        if (!e1 && inds && inds.length > 0) {
          const normalizedInds = inds.map(i => ({
            ...i,
            opd: i.opd_short || i.opd || 'Belum Ditentukan'
          }));
          return {
            source: 'supabase',
            goals: base.goals,
            opds: base.opds,
            indicators: normalizedInds,
            programs: (!e2 && progs && progs.length > 0)
              ? progs.map(p => ({ ...p, opd: p.opd_short || p.opd || '' }))
              : base.programs
          };
        }
      } catch (err) {
        console.warn('Gagal memuat dari Supabase, beralih ke data lokal:', err);
      }
    }

    // Fallback ke data lokal + overrides
    const overrides = getLocalOverrides();
    const indicators = base.indicators.map(ind => {
      if (overrides[ind.id]) {
        return { ...ind, ...overrides[ind.id] };
      }
      return ind;
    });

    return {
      source: 'local',
      goals: base.goals,
      opds: base.opds,
      indicators,
      programs: base.programs
    };
  }

  async function updateIndicatorProgress(indicatorId, patch, actorOpd) {
    const client = getClient();
    if (client) {
      try {
        const { error } = await client
          .from('indicators')
          .update({
            real2026: patch.real2026,
            is_provisional: patch.is_provisional,
            verification_status: patch.verification_status,
            updated_at: new Date().toISOString()
          })
          .eq('id', indicatorId);

        if (!error) {
          await client.from('verification_logs').insert({
            entity_type: 'indicator',
            entity_id: indicatorId,
            action: patch.verification_status,
            actor_opd: actorOpd,
            note: patch.is_provisional ? 'Data Sementara (Tahun Sebelumnya)' : 'Update Capaian 2026'
          });
          return { ok: true, mode: 'supabase' };
        }
      } catch (err) {
        console.warn('Supabase update error, menyimpan lokal:', err);
      }
    }

    saveLocalOverride(indicatorId, patch);
    return { ok: true, mode: 'local' };
  }

  window.SDGS_DB = {
    getConfig,
    saveConfig,
    getClient,
    loadDashboardData,
    updateIndicatorProgress
  };
})();
