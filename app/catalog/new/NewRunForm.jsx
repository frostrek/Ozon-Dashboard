'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import TypeSelect from '../../components/TypeSelect';

const WEIGHT_BANDS = [
  { id: 'upto100', label: 'Up to 100 g', help: 'Allows packs of 2, 3 & 4' },
  { id: 'upto200', label: '101–200 g', help: 'Allows pack of 2' },
  { id: 'upto500', label: '201–500 g', help: 'Single unit' },
  { id: 'over500', label: 'Over 500 g', help: 'Single unit' },
  { id: 'unknown', label: 'Unknown weight', help: 'Single unit' },
];

const EMPTY_BANDS = {
  upto100: false,
  upto200: false,
  upto500: false,
  over500: false,
  unknown: false,
};

const RATING_CHOICES = [
  { id: '0', label: 'Any rating' },
  { id: '3', label: '3★ & up' },
  { id: '4', label: '4★ & up' },
  { id: '4.5', label: '4.5★ & up' },
];

const CUSTOM_CONDITIONS = [
  { id: 'weight-max', label: 'Weight at most', unit: 'grams' },
  { id: 'weight-min', label: 'Weight at least', unit: 'grams' },
  { id: 'rating-min', label: 'Rating at least', unit: 'stars' },
  { id: 'price-max', label: 'Price at most', unit: 'INR' },
  { id: 'price-min', label: 'Price at least', unit: 'INR' },
];

const EXTRA_RULES = [
  { id: 'inStockOnly', label: 'In-stock only', help: 'Skip out-of-stock Amazon listings.' },
  { id: 'skipSponsored', label: 'Skip sponsored ads', help: 'Exclude paid search placements.' },
  { id: 'skipUnrated', label: 'Skip unrated items', help: 'Require at least one customer review.' },
  { id: 'makePacks', label: 'Create quantity packs', help: 'Generate 2x/3x/4x packs for light items.' },
  { id: 'includeShades', label: 'Include shade variants', help: 'Push each color/shade as its own listing.' },
];

const EMPTY_RULES = {
  minRating: 0,
  inStockOnly: false,
  skipSponsored: false,
  skipUnrated: false,
  makePacks: false,
  includeShades: false,
  custom: { kind: '', amount: '' },
};

function isOldDefaultSelection(bands = {}, rules = {}) {
  return Boolean(bands.upto100 && bands.upto200 && bands.upto500 && !bands.over500 && !bands.unknown
    && Number(rules.minRating) === 4 && rules.inStockOnly && rules.makePacks && rules.includeShades
    && !rules.skipSponsored && !rules.skipUnrated && !rules.custom?.kind);
}

export default function NewRunForm({ accounts, activeRun = null }) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'all');
  const [keyword, setKeyword] = useState('');
  const [scrapeMode, setScrapeMode] = useState('keyword');
  const [uploadAsVariant, setUploadAsVariant] = useState(false);
  const [brand, setBrand] = useState('');
  const [choice, setChoice] = useState('search');
  const [category, setCategory] = useState(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [picked, setPicked] = useState(null);
  const [searchNote, setSearchNote] = useState('');
  const [searching, setSearching] = useState(false);
  const [manualCatId, setManualCatId] = useState('');
  const [manualTypeId, setManualTypeId] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [progressNote, setProgressNote] = useState('');
  const [progressFound, setProgressFound] = useState(false);
  const [lastPage, setLastPage] = useState(0);
  const [startPage, setStartPage] = useState('1');
  const [skipScrape, setSkipScrape] = useState(false);
  const [oldPriceMultiplier, setOldPriceMultiplier] = useState('2');
  const [pages, setPages] = useState('3');
  const [productCount, setProductCount] = useState('20');
  const [skipProductLimit, setSkipProductLimit] = useState(false);
  const [weightBands, setWeightBands] = useState(EMPTY_BANDS);
  const [scrapeRules, setScrapeRules] = useState(EMPTY_RULES);
  const [showFilters, setShowFilters] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [stoppingId, setStoppingId] = useState('');
  const searchSerial = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/catalog/settings', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => {
        if (cancelled || !data) return;
        if (data.startPage != null) setStartPage(String(data.startPage || 1));
        if (data.pages != null) setPages(String(data.pages || 3));
        if (data.oldPriceMultiplier != null) setOldPriceMultiplier(String(data.oldPriceMultiplier || 2));
        const savedCount = Number(data.productLimit);
        setSkipProductLimit(savedCount === 0);
        if (savedCount > 0) setProductCount(String(savedCount));
        const savedBands = { ...EMPTY_BANDS, ...(data.weightBands || {}) };
        const savedRules = { ...EMPTY_RULES, ...(data.scrapeRules || {}), custom: { ...EMPTY_RULES.custom, ...(data.scrapeRules?.custom || {}) } };
        if (!isOldDefaultSelection(savedBands, savedRules)) {
          setWeightBands(savedBands);
          setScrapeRules({
            ...savedRules,
            custom: {
              kind: savedRules.custom?.kind || '',
              amount: Number(savedRules.custom?.amount) > 0 ? String(savedRules.custom.amount) : '',
            },
          });
        }
        setSettingsReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setOldPriceMultiplier('2');
          setPages('3');
          setStartPage('1');
          setSettingsReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const kw = keyword.trim();
    const cat = chosenCategory();
    if (!kw || scrapeMode !== 'keyword' || !cat?.catId || !cat?.typeId) {
      setProgressFound(false);
      setProgressNote('');
      return undefined;
    }
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        keyword: kw,
        brand: brand.trim(),
        catId: String(cat.catId),
        typeId: String(cat.typeId),
      });
      fetch(`/api/catalog/progress?${params}`, { cache: 'no-store' })
        .then((response) => response.json().catch(() => ({})))
        .then((data) => {
          setProgressFound(Boolean(data.found));
          setLastPage(Number(data.lastPage) || 0);
          setProgressNote(data.message || '');
          if (data.found) {
            setSkipScrape(false);
            setStartPage(String(Number(data.suggestedPage) || Number(data.lastPage) + 1));
          }
        })
        .catch(() => setProgressFound(false));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [keyword, brand, choice, picked, manualCatId, manualTypeId, scrapeMode]);

  useEffect(() => {
    if (choice !== 'search') return undefined;
    const text = query.trim();
    if (text.length < 2) return undefined;
    const serial = searchSerial.current + 1;
    searchSerial.current = serial;
    const timer = window.setTimeout(() => searchCategories(serial, text), 300);
    return () => window.clearTimeout(timer);
  }, [query, choice]);

  useEffect(() => {
    if (choice !== 'search' || category) return;
    let term = '';
    if (scrapeMode === 'keyword') {
      term = keyword.trim();
    } else if (scrapeMode === 'url' && keyword.trim()) {
      const m = keyword.match(/\/(?:bestsellers|zgbs|s)\/([a-z0-9-]+)/i);
      if (m && m[1]) term = m[1].replace(/-/g, ' ');
    }
    if (term.length < 3) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/catalog/categories?q=${encodeURIComponent(term)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (Array.isArray(data?.results) && data.results.length > 0 && !category) {
          setResults(data.results);
          setCategory(data.results[0]);
        }
      } catch {
        // non-fatal
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [keyword, scrapeMode, choice, category]);

  async function searchCategories(serial, text) {
    setSearching(true);
    setSearchNote('');
    try {
      const response = await fetch(`/api/catalog/categories?q=${encodeURIComponent(text)}`, { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (serial !== searchSerial.current) return;
      setResults(Array.isArray(data.results) ? data.results : []);
      if (!response.ok || data.error) setSearchNote(data.error || 'Category search failed.');
      else if (!data.results?.length) setSearchNote('No matching categories found.');
    } catch {
      if (serial === searchSerial.current) setSearchNote('Category search failed.');
    } finally {
      if (serial === searchSerial.current) setSearching(false);
    }
  }

  function chosenCategory() {
    if (choice === 'custom') {
      const catId = Number(manualCatId);
      const typeId = Number(manualTypeId);
      if (!catId || !typeId) return null;
      return { catId, typeId, label: manualLabel.trim() || `${catId} / ${typeId}` };
    }
    return picked?.catId && picked?.typeId ? picked : category;
  }

  async function stopActive(run) {
    if (!window.confirm(`Stop "${run.title}"? Products already scraped stay on that run.`)) return;
    setStoppingId(run.runId);
    setError('');
    try {
      const response = await fetch(`/api/catalog-jobs/${run.runId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || 'That run could not be stopped.');
        return;
      }
      router.refresh();
    } catch {
      setError('That run could not be stopped.');
    } finally {
      setStoppingId('');
    }
  }

  async function startRun(event) {
    event?.preventDefault();
    setError('');
    const trimmedKeyword = keyword.trim();
    if (!trimmedKeyword) {
      setError(
        scrapeMode === 'asins'
          ? 'Paste at least one Amazon ASIN.'
          : scrapeMode === 'url'
            ? 'Paste an Amazon URL (bestseller, brand store, category, or search link).'
            : 'Enter a category or keyword to scrape.',
      );
      return;
    }
    if (scrapeMode === 'url' && !/^https?:\/\/([^/]+\.)?amazon\./i.test(trimmedKeyword)) {
      setError('Enter a valid Amazon URL (e.g. https://www.amazon.in/gp/bestsellers/...).');
      return;
    }
    const selected = chosenCategory();
    if (!selected) {
      setError(choice === 'custom'
        ? 'Enter both Category ID and Type ID.'
        : 'Select an Ozon category before starting.');
      return;
    }
    if (!skipProductLimit && !(Number(productCount) >= 1)) {
      setError('Enter how many products to collect, or enable "No limit".');
      return;
    }
    if (scrapeRules.custom?.kind && !(Number(scrapeRules.custom.amount) > 0)) {
      setError('Enter a number for the custom condition, or clear it.');
      return;
    }
    if (!(Number(oldPriceMultiplier) >= 1)) {
      setError('Old price multiplier must be at least 1.');
      return;
    }
    const pageCount = skipScrape ? 0 : Number(pages);
    if (!skipScrape && !(pageCount >= 1 && pageCount <= 10)) {
      setError('Pages to scrape must be between 1 and 10 (or enable "Use saved products only").');
      return;
    }

    setStarting(true);
    try {
      const parsedAsins = scrapeMode === 'asins'
        ? [...new Set(trimmedKeyword.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9]{8,14}$/.test(s)))]
        : [];
      const response = await fetch('/api/catalog-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          mode: 'bulk',
          action: 'preview',
          keyword: trimmedKeyword,
          sourceUrl: scrapeMode === 'url' ? trimmedKeyword : '',
          asins: parsedAsins,
          brand: brand.trim(),
          pages: pageCount,
          startPage: Math.max(1, Number(startPage) || 1),
          oldPriceMultiplier: Number(oldPriceMultiplier) || 2,
          maxProducts: skipProductLimit ? 0 : Number(productCount),
          weightBands: null,
          applyWeightGate: false,
          scrapeRules,
          category: selected,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.runId) {
        setError(data.error || 'The scraping run could not be started.');
        if (data.runId) router.push(`/catalog/runs/${data.runId}`);
        return;
      }
      router.push(`/catalog/runs/${data.runId}`);
      fetch('/api/catalog/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startPage: Number(startPage) || 1,
          pages: pageCount,
          oldPriceMultiplier: Number(oldPriceMultiplier),
          uploadAsVariant,
          productLimit: skipProductLimit ? 0 : Number(productCount),
          weightBands: null,
          applyWeightGate: false,
          scrapeRules,
        }),
      }).catch(() => {});
    } catch {
      setError('The scraping run could not be started.');
    } finally {
      setStarting(false);
    }
  }

  const activeCategory = chosenCategory();
  const activeAccount = accountId === 'all'
    ? `All Accounts (${accounts.length} stores)`
    : (accounts.find((a) => a.id === accountId)?.name || '—');
  const activeFilterCount =
    Object.values(weightBands).filter(Boolean).length
    + (Number(scrapeRules.minRating) > 0 ? 1 : 0)
    + EXTRA_RULES.filter((r) => Boolean(scrapeRules[r.id])).length
    + (scrapeRules.custom?.kind ? 1 : 0);

  return (
    <form className="catalog-new-layout" onSubmit={startRun}>
      {activeRun ? (
        <div className="catalog-live" role="status" style={{ gridColumn: '1 / -1' }}>
          <span className="catalog-spinner" aria-hidden="true" />
          <span>
            <Link href={`/catalog/runs/${activeRun.runId}`}><strong>{activeRun.title}</strong></Link>
            {' '}is currently running for {activeRun.accountName}. Starting a new run will run separately.
          </span>
          <button
            type="button"
            className="button-secondary"
            style={{ marginLeft: 'auto' }}
            disabled={stoppingId === activeRun.runId}
            onClick={() => stopActive(activeRun)}
          >
            {stoppingId === activeRun.runId ? 'Stopping...' : 'Stop active run'}
          </button>
        </div>
      ) : null}

      <div className="catalog-new-main">
        {/* Card 1: Source & Seller */}
        <section className="catalog-card">
          <div className="catalog-card-head">
            <h2>1. Amazon Source &amp; Seller</h2>
            <div className="catalog-seg" role="tablist" aria-label="Scrape mode">
              <button
                type="button"
                className={scrapeMode === 'keyword' ? 'is-on' : ''}
                onClick={() => setScrapeMode('keyword')}
              >
                Keyword Search
              </button>
              <button
                type="button"
                className={scrapeMode === 'asins' ? 'is-on' : ''}
                onClick={() => setScrapeMode('asins')}
              >
                Paste ASINs
              </button>
              <button
                type="button"
                className={scrapeMode === 'url' ? 'is-on' : ''}
                onClick={() => setScrapeMode('url')}
              >
                By Amazon URL
              </button>
            </div>
          </div>

          <div className="catalog-grid-2">
            <label className="field">
              <span className="field-label">Target Ozon Account</span>
              <TypeSelect
                label="Account"
                value={accountId}
                options={[
                  { id: 'all', label: 'All Accounts (Push to all active stores)' },
                  ...accounts.map((account) => ({ id: account.id, label: account.name })),
                ]}
                onChange={setAccountId}
              />
            </label>

            <label className="field">
              <span className="field-label">Brand Filter <small style={{ fontWeight: 400, color: '#64748B' }}>(optional)</small></span>
              <input
                value={brand}
                onChange={(event) => setBrand(event.target.value)}
                placeholder="e.g. Minimalist, L'Oreal (leave blank for all)"
              />
            </label>
          </div>

          {scrapeMode === 'asins' ? (
            <label className="field" style={{ marginTop: 14 }}>
              <span className="field-label">Amazon ASINs (comma or newline separated)</span>
              <textarea
                rows={3}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="B0D6Y4MDLY, B0D4F77ZLB, B0DGX67T1L"
                style={{ fontFamily: 'monospace', fontSize: 13 }}
              />
            </label>
          ) : scrapeMode === 'url' ? (
            <label className="field" style={{ marginTop: 14 }}>
              <span className="field-label">Amazon Page URL (Bestseller, Brand Store, Category, or Search)</span>
              <input
                type="url"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="https://www.amazon.in/gp/bestsellers/grocery/..."
                style={{ fontSize: 13 }}
              />
            </label>
          ) : (
            <label className="field" style={{ marginTop: 14 }}>
              <span className="field-label">Amazon Search Keyword</span>
              <input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="e.g. sunscreen, vitamin c serum, face wash"
                autoFocus
              />
            </label>
          )}
        </section>

        {/* Card 2: Ozon Category */}
        <section className="catalog-card">
          <div className="catalog-card-head">
            <h2>2. Target Ozon Category</h2>
            {activeCategory ? (
              <span className="catalog-cat-badge">{activeCategory.label}</span>
            ) : null}
          </div>

          <div className="catalog-pill-row">
            <button
              type="button"
              className={`catalog-pill${choice === 'search' ? ' is-on' : ''}`}
              onClick={() => setChoice('search')}
            >
              Search Ozon Categories
            </button>
            <button
              type="button"
              className={`catalog-pill${choice === 'custom' ? ' is-on' : ''}`}
              onClick={() => setChoice('custom')}
            >
              Custom IDs
            </button>
          </div>

          {choice === 'search' ? (
            <div className="catalog-subpanel">
              <div className="catalog-grid-2">
                <label className="field">
                  <span className="field-label">Search Ozon Category</span>
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Type at least 2 letters, e.g. Face Cream"
                    autoFocus
                  />
                </label>
                <label className="field">
                  <span className="field-label">Select Matching Category</span>
                  <select
                    aria-label="Category"
                    value={picked ? `${picked.catId}:${picked.typeId}` : ''}
                    onChange={(event) => {
                      const next = event.target.value;
                      const item = results.find((row) => `${row.catId}:${row.typeId}` === next)
                        || (picked && `${picked.catId}:${picked.typeId}` === next ? picked : null);
                      if (!item) return;
                      setPicked(item);
                      setCategory(item);
                    }}
                  >
                    <option value="">
                      {searching
                        ? 'Searching...'
                        : (searchNote || (results.length ? 'Choose a category' : (query.trim().length < 2 ? 'Type to search' : 'No matches')))}
                    </option>
                    {results.map((item) => (
                      <option key={`${item.catId}:${item.typeId}`} value={`${item.catId}:${item.typeId}`}>
                        {item.label}
                      </option>
                    ))}
                    {picked && !results.some((item) => item.catId === picked.catId && item.typeId === picked.typeId) ? (
                      <option value={`${picked.catId}:${picked.typeId}`}>{picked.label}</option>
                    ) : null}
                  </select>
                </label>
              </div>
            </div>
          ) : null}

          {choice === 'custom' ? (
            <div className="catalog-subpanel catalog-grid-3">
              <label className="field">
                <span className="field-label">Category ID</span>
                <input value={manualCatId} onChange={(event) => setManualCatId(event.target.value)} inputMode="numeric" placeholder="17028991" />
              </label>
              <label className="field">
                <span className="field-label">Type ID</span>
                <input value={manualTypeId} onChange={(event) => setManualTypeId(event.target.value)} inputMode="numeric" placeholder="93897" />
              </label>
              <label className="field">
                <span className="field-label">Label</span>
                <input value={manualLabel} onChange={(event) => setManualLabel(event.target.value)} placeholder="Face Cream" />
              </label>
            </div>
          ) : null}
        </section>

        {/* Card 3: Optional Filters & Weight Rules */}
        <section className="catalog-card">
          <div className="catalog-card-head" style={{ marginBottom: showFilters ? 16 : 0 }}>
            <div>
              <h2>3. Weight &amp; Quality Filters <small style={{ fontWeight: 500, color: '#64748B' }}>(optional)</small></h2>
              {!showFilters ? (
                <p className="field-help" style={{ margin: '4px 0 0' }}>
                  {activeFilterCount > 0 ? `${activeFilterCount} filter rule(s) active` : 'No restrictions active — all weights and ratings will be kept.'}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="dash-outline"
              style={{ padding: '6px 12px', fontSize: 12.5 }}
              onClick={() => setShowFilters((v) => !v)}
            >
              {showFilters ? 'Hide filters' : 'Customize filters'}
            </button>
          </div>

          <label className="field" style={{ marginTop: 10 }}>
            <span className="field-label">Maximum Weight (grams, optional)</span>
            <input
              inputMode="numeric"
              value={scrapeRules?.custom?.kind === 'weight_max' ? (scrapeRules.custom.amount || '') : ''}
              placeholder="e.g. 500 (leave blank for no limit)"
              onChange={(event) => {
                const val = event.target.value.replace(/[^\d]/g, '');
                setScrapeRules((current) => ({
                  ...current,
                  custom: val ? { kind: 'weight_max', amount: val } : { kind: 'none', amount: '' },
                }));
              }}
            />
          </label>

          {false && showFilters ? (
            <div className="catalog-filters-stack">
              <fieldset className="catalog-condition" disabled={!settingsReady}>
                <legend>Allowed Weight Bands</legend>
                <div className="catalog-checks-grid">
                  {WEIGHT_BANDS.map((band) => (
                    <label key={band.id}>
                      <input
                        type="checkbox"
                        checked={Boolean(weightBands[band.id])}
                        onChange={(event) => setWeightBands((current) => ({ ...current, [band.id]: event.target.checked }))}
                      />
                      <span>
                        <span className="field-label">{band.label}</span>
                        <span className="field-help">{band.help}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="catalog-condition" disabled={!settingsReady}>
                <legend>Minimum Star Rating</legend>
                <div className="catalog-pill-row" style={{ marginBottom: 0 }}>
                  {RATING_CHOICES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`catalog-pill${String(scrapeRules.minRating || 0) === item.id ? ' is-on' : ''}`}
                      onClick={() => setScrapeRules((current) => ({ ...current, minRating: Number(item.id) }))}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="catalog-condition" disabled={!settingsReady}>
                <legend>Listing Rules</legend>
                <div className="catalog-checks-grid">
                  {EXTRA_RULES.map((rule) => (
                    <label key={rule.id}>
                      <input
                        type="checkbox"
                        checked={Boolean(scrapeRules[rule.id])}
                        onChange={(event) => setScrapeRules((current) => ({ ...current, [rule.id]: event.target.checked }))}
                      />
                      <span>
                        <span className="field-label">{rule.label}</span>
                        <span className="field-help">{rule.help}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="catalog-condition" disabled={!settingsReady}>
                <legend>Custom Limit</legend>
                <div className="catalog-grid-2">
                  <label className="field">
                    <span className="field-label">Condition</span>
                    <select
                      value={scrapeRules.custom?.kind || ''}
                      onChange={(event) => setScrapeRules((current) => ({
                        ...current,
                        custom: { kind: event.target.value, amount: event.target.value ? current.custom?.amount || '' : '' },
                      }))}
                    >
                      <option value="">None</option>
                      {CUSTOM_CONDITIONS.map((item) => (
                        <option key={item.id} value={item.id}>{item.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">
                      Value {scrapeRules.custom?.kind ? `(${CUSTOM_CONDITIONS.find((c) => c.id === scrapeRules.custom.kind)?.unit || ''})` : ''}
                    </span>
                    <input
                      inputMode="decimal"
                      disabled={!scrapeRules.custom?.kind}
                      value={scrapeRules.custom?.amount || ''}
                      placeholder="e.g. 500"
                      onChange={(event) => setScrapeRules((current) => ({
                        ...current,
                        custom: { ...current.custom, amount: event.target.value.replace(/[^\d.]/g, '') },
                      }))}
                    />
                  </label>
                </div>
              </fieldset>
            </div>
          ) : null}
        </section>
      </div>

      {/* Right Column: Batch, Pricing & Launch */}
      <aside className="catalog-new-side">
        <section className="catalog-card">
          <h2>Batch &amp; Pricing</h2>
          <div className="catalog-side-fields">
            <div className="field">
              <span className="field-label">Products to collect</span>
              <input
                inputMode="numeric"
                value={skipProductLimit ? '' : productCount}
                placeholder="e.g. 20"
                disabled={skipProductLimit}
                onChange={(event) => {
                  setSkipProductLimit(false);
                  setProductCount(event.target.value.replace(/[^\d]/g, ''));
                }}
              />
              <label className="catalog-inline-check">
                <input type="checkbox" checked={skipProductLimit} onChange={(event) => setSkipProductLimit(event.target.checked)} />
                <span>No limit (keep all matching items)</span>
              </label>
            </div>

            {false && (
              <>
            <div className="field">
              <span className="field-label">Pages to scrape (1–10)</span>
              <input
                inputMode="numeric"
                value={skipScrape ? '0' : pages}
                placeholder="3"
                disabled={skipScrape}
                onChange={(event) => setPages(event.target.value.replace(/[^\d]/g, ''))}
              />
              <label className="catalog-inline-check">
                <input type="checkbox" checked={skipScrape} onChange={(event) => setSkipScrape(event.target.checked)} />
                <span>Skip scraping (use saved catalog only)</span>
              </label>
            </div>

            <div className="catalog-grid-2">
              <label className="field">
                <span className="field-label">Start page</span>
                <input
                  inputMode="numeric"
                  value={startPage}
                  disabled={skipScrape}
                  onChange={(event) => setStartPage(event.target.value.replace(/[^\d]/g, ''))}
                />
              </label>
              <label className="field">
                <span className="field-label">Old price multiplier</span>
                <input
                  inputMode="decimal"
                  value={oldPriceMultiplier}
                  onChange={(event) => setOldPriceMultiplier(event.target.value.replace(/[^\d.]/g, ''))}
                />
              </label>
            </div>
              </>
            )}

            <label className="catalog-checkbox" style={{ marginTop: 12, display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={uploadAsVariant}
                onChange={(event) => setUploadAsVariant(event.target.checked)}
              />
              <span>Group as Variants on Ozon (uncheck for Single Standalone products)</span>
            </label>

            {progressFound && progressNote ? (
              <p className="catalog-progress-hint">
                Previously scraped through page {lastPage}. Suggested start page: {Number(lastPage) + 1}.
              </p>
            ) : null}
          </div>
        </section>

        <section className="catalog-card catalog-launch-card">
          <h3>Run Summary</h3>
          <dl className="catalog-summary-dl">
            <div><dt>Account</dt><dd>{activeAccount}</dd></div>
            <div><dt>Source</dt><dd>{keyword.trim() ? (scrapeMode === 'asins' ? 'ASIN batch' : keyword.trim()) : 'Not set'}</dd></div>
            <div><dt>Ozon Category</dt><dd>{activeCategory?.label || 'Not selected'}</dd></div>
            <div><dt>Batch</dt><dd>{skipScrape ? 'Saved only' : `${pages || 3} page(s)`} · {skipProductLimit ? 'No limit' : `${productCount || 20} max`}</dd></div>
          </dl>

          {error ? <p className="notice notice-error" role="alert" style={{ marginBottom: 12 }}>{error}</p> : null}

          <button type="submit" className="dash-primary catalog-launch-btn" disabled={starting || !settingsReady}>
            {starting ? 'Starting run...' : 'Start Scraping & Preview'}
          </button>
          <p className="field-help" style={{ textAlign: 'center', margin: '8px 0 0' }}>
            You will preview translated titles &amp; USD prices before anything is pushed to Ozon.
          </p>
        </section>
      </aside>
    </form>
  );
}
