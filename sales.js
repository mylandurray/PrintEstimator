/* Sales price estimator. All rates in SALES_PRICING are selling rates (ex VAT). */
(function () {
    'use strict';
    const P = SALES_PRICING;
    const SHEETS = { SRA3: { width: 320, height: 450 }, SRA2: { width: 450, height: 640 }, SRA1: { width: 640, height: 900 }, A3: { width: 297, height: 420 }, A2: { width: 420, height: 594 } };
    const SIZES = {
        BC: ['Business card 85 × 55', 85, 55], A6: ['A6 105 × 148', 105, 148], A5: ['A5 148 × 210', 148, 210], A4: ['A4 210 × 297', 210, 297],
        A3: ['A3 297 × 420', 297, 420], DL: ['DL 99 × 210', 99, 210], SQ148: ['Square 148 × 148', 148, 148], SQ210: ['Square 210 × 210', 210, 210], CUSTOM: ['Custom size…', 0, 0]
    };
    const PRODUCTS = {
        flyers: { label: 'Flyers & leaflets', jobType: 'Pages', sizes: ['A6', 'A5', 'A4', 'A3', 'DL', 'SQ148', 'SQ210', 'CUSTOM'], size: 'A5', sides: '2', qty: 500, breaks: [100, 250, 500, 1000, 2500, 5000] },
        posters: { label: 'Posters', jobType: 'Pages', sizes: ['A4', 'A3', 'CUSTOM'], size: 'A3', sides: '1', qty: 50, breaks: [10, 25, 50, 100, 250, 500] },
        cards: { label: 'Business cards', jobType: 'Cards', sizes: ['BC', 'CUSTOM'], size: 'BC', sides: '2', qty: 250, breaks: [100, 250, 500, 1000, 2500] },
        greetings: { label: 'Greeting cards', jobType: 'Pages', sizes: ['A6', 'A5', 'SQ148', 'CUSTOM'], size: 'A6', sides: '2', qty: 100, breaks: [25, 50, 100, 250, 500, 1000] },
        books: { label: 'Booklets & books', jobType: 'Books', sizes: ['A6', 'A5', 'A4', 'SQ210', 'CUSTOM'], size: 'A5', sides: '2', qty: 100, breaks: [25, 50, 100, 250, 500, 1000] },
        documents: { label: 'Documents & reports', jobType: 'Documents', sizes: ['A5', 'A4', 'A3'], size: 'A4', sides: '2', qty: 25, breaks: [5, 10, 25, 50, 100, 250] }
    };
    const $ = id => document.getElementById(id);
    const eur = v => '€' + v.toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const eachEur = v => '€' + v.toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 3 : 2 });
    let product = 'flyers';
    let lastSummary = '';

    const stockLabel = s => `${s.name} · ${s.size}`;
    function fillStocks(select, filter, keep, extra) {
        const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
        const matches = P.stocks.map((s, i) => [s, i]).filter(([s]) => words.every(w => stockLabel(s).toLowerCase().includes(w)));
        select.replaceChildren(...(extra ? [new Option(extra, '')] : []), ...matches.map(([s, i]) => new Option(stockLabel(s), String(i))));
        if (keep !== undefined && [...select.options].some(o => o.value === keep)) select.value = keep;
        else if (!extra && select.options.length) select.selectedIndex = 0;
    }
    function defaultStock() {
        const prefer = ['silk 350', 'silk 300', 'silk', ''];
        for (const p of prefer) {
            const words = p.split(' ').filter(Boolean);
            const i = P.stocks.findIndex(s => s.size === 'SRA3' && words.every(w => s.name.toLowerCase().includes(w)));
            if (i >= 0) return String(i);
        }
        return '0';
    }

    function renderProducts() {
        $('products').replaceChildren(...Object.entries(PRODUCTS).map(([key, p]) => {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = p.label; b.setAttribute('aria-pressed', String(key === product));
            b.addEventListener('click', () => selectProduct(key));
            return b;
        }));
    }
    function selectProduct(key) {
        product = key;
        const p = PRODUCTS[key];
        renderProducts();
        $('size').replaceChildren(...p.sizes.map(s => new Option(SIZES[s][0], s)));
        $('size').value = p.size;
        $('sides').value = p.sides;
        $('quantity').value = p.qty;
        sync(); update();
    }
    function sync() {
        const p = PRODUCTS[product];
        document.querySelectorAll('[data-show]').forEach(el => {
            const show = el.dataset.show === 'pur' ? product === 'books' && $('binding').value === 'pur' : el.dataset.show === product;
            el.hidden = !show;
        });
        $('customRow').hidden = $('size').value !== 'CUSTOM';
        $('sidesField').hidden = p.jobType === 'Books' || product === 'greetings' && $('cardFormat').value !== 'flat';
        $('lamField').querySelector('select').options[2].hidden = product === 'books';
        if (product === 'books' && $('lamination').value === 'double') $('lamination').value = 'single';
        $('stockLabel').textContent = product === 'books' ? 'Inner paper' : 'Paper';
        $('printLabel').textContent = product === 'books' ? 'Printing (inner and cover)' : 'Printing';
        $('qtyHint').textContent = { books: 'books', documents: 'sets' }[product] || '';
        $('pagesHint').textContent = { saddle: 'inner pages, multiple of 4, plus cover', pur: 'inner pages, multiple of 2, plus cover', wiro: 'inner pages, multiple of 2, plus covers' }[$('binding').value];
        $('lamField').firstChild.textContent = product === 'books' ? 'Cover lamination' : 'Lamination';
    }

    function finished() {
        if ($('size').value === 'CUSTOM') return { width: Number($('customWidth').value), height: Number($('customHeight').value) };
        const [, width, height] = SIZES[$('size').value];
        return { width, height };
    }
    function readSpec() {
        const stock = P.stocks[Number($('stock').value)];
        if (!stock) throw new Error('Choose a paper.');
        const p = PRODUCTS[product];
        const notes = [];
        const job = {
            jobType: p.jobType, category: product, cardSizing: true, stock, finished: finished(),
            printType: $('print').value, coverPrintType: $('print').value, sidesPerSheet: Number($('sides').value),
            laminationType: $('lamination').value, cuttingType: 'yes', foldingType: 'no', creasingType: 'no', staplingType: 'no', extras: [],
            production: { spoilagePercent: P.spoilagePercent, setupFixed: P.setupFixed, foldStyle: 'standard', laminationFilm: 'standard', punching: 'none', cardFormat: 'flat', designCount: 1, creaseCount: 1, stapleCount: 1 }
        };
        if (product === 'flyers' && $('fold').value === 'yes') {
            job.foldingType = 'yes';
            if (job.stock.name.match(/(\d+)\s*gsm/i)?.[1] >= 170) { job.creasingType = 'yes'; notes.push('Creased before folding (170gsm and heavier).'); }
            notes.push('Size is the open, flat size before folding.');
        }
        if (product === 'greetings') {
            job.production.cardFormat = $('cardFormat').value;
            if (job.production.cardFormat !== 'flat') { job.creasingType = 'yes'; job.foldingType = 'yes'; job.sidesPerSheet = 2; notes.push('Size is the finished, folded size. Creased and folded.'); }
        }
        if (product === 'books') {
            const binding = $('binding').value, step = binding === 'saddle' ? 4 : 2;
            let inner = Math.max(step, Math.ceil(Number($('pages').value) / step) * step || step);
            if (inner !== Number($('pages').value)) notes.push(`Rounded up to ${inner} inner pages.`);
            Object.assign(job, { bindingType: binding, pageCount: inner + 4, coverSides: 2, innerSides: 2, spineWidth: Number($('spine').value) });
            if ($('coverStock').value !== '') job.coverStock = P.stocks[Number($('coverStock').value)];
            if (binding === 'pur' && !(job.spineWidth > 0)) throw new Error('Enter a spine width for PUR binding.');
            if (binding === 'saddle' && inner + 4 > 64) notes.push('Over 64 pages is usually too thick to saddle stitch. Consider PUR or wiro.');
        }
        if (product === 'documents') {
            job.pageCount = Number($('docPages').value);
            job.staplingType = $('stapling').value;
        }
        return { job, notes };
    }
    function price(job, quantity) {
        return PrintEngine.estimate({ ...job, quantity }, P.settings, SHEETS);
    }

    function update() {
        sync();
        let spec, result;
        const quantity = Number($('quantity').value);
        try {
            spec = readSpec();
            result = price(spec.job, quantity);
        } catch (error) {
            $('total').textContent = '—'; $('unit').textContent = ''; $('detail').textContent = '';
            $('warnings').replaceChildren(); $('breaks').replaceChildren();
            $('error').hidden = false;
            $('error').textContent = /does not fit the printable sheet/.test(error.message)
                ? 'Too big for the digital press sheet (about 310 × 440 mm printable). Ask estimating for a large-format price.'
                : error.message;
            $('copy').disabled = true; lastSummary = '';
            return;
        }
        $('error').hidden = true; $('copy').disabled = false;
        const total = result.sellingTotal;
        $('total').textContent = eur(total);
        $('unit').textContent = `${eachEur(total / quantity)} each · ${quantity.toLocaleString('en-IE')} ${PRODUCTS[product].jobType === 'Books' ? 'books' : PRODUCTS[product].jobType === 'Documents' ? 'sets' : 'pieces'} · ex VAT`;
        const ups = result.layout?.ups;
        $('detail').textContent = ups && PRODUCTS[product].jobType !== 'Documents' ? `${ups} up on the press sheet.` : '';
        const warnings = [...spec.notes, ...result.warnings.filter(w => !/^Confirm (PUR|staple)|^Open print size|^Folding uses|^Wiro rate/.test(w))];
        if (spec.job.bindingType === 'pur') warnings.push('PUR price assumes the spine width entered. Estimating will confirm it from the paper.');
        $('warnings').replaceChildren(...warnings.map(w => Object.assign(document.createElement('li'), { textContent: w })));

        const qtys = [...new Set([...PRODUCTS[product].breaks, quantity])].sort((a, b) => a - b);
        const rows = [];
        const lines = [];
        for (const q of qtys) {
            let r; try { r = price(spec.job, q); } catch { continue; }
            const tr = document.createElement('tr');
            if (q === quantity) tr.className = 'current';
            for (const text of [q.toLocaleString('en-IE'), eur(r.sellingTotal), eachEur(r.sellingTotal / q)]) tr.append(Object.assign(document.createElement('td'), { textContent: text }));
            rows.push(tr);
            lines.push(`  ${q.toLocaleString('en-IE')}: ${eur(r.sellingTotal)} (${eachEur(r.sellingTotal / q)} each)`);
        }
        $('breaks').replaceChildren(...rows);
        lastSummary = [
            `${PRODUCTS[product].label}: ${describe(spec.job)}`,
            `Estimate for ${quantity.toLocaleString('en-IE')}: ${eur(total)} ex VAT (${eachEur(total / quantity)} each)`,
            'Other quantities:', ...lines,
            'Estimate only, subject to artwork and spec check. Excludes VAT and delivery.'
        ].join('\n');
    }
    function describe(job) {
        const size = $('size').value === 'CUSTOM' ? `${job.finished.width} × ${job.finished.height} mm` : SIZES[$('size').value][0];
        const parts = [size, job.stock.name];
        if (job.jobType === 'Books') parts.push(`${job.pageCount - 4}pp + cover`, $('binding').selectedOptions[0].text, job.coverStock ? `cover ${job.coverStock.name}` : 'self cover stock');
        if (job.jobType === 'Documents') parts.push(`${job.pageCount} pages per set`, $('stapling').selectedOptions[0].text.toLowerCase());
        if (product === 'greetings') parts.push($('cardFormat').selectedOptions[0].text.toLowerCase());
        parts.push($('print').selectedOptions[0].text.toLowerCase());
        if (!$('sidesField').hidden) parts.push($('sides').selectedOptions[0].text.toLowerCase());
        if (job.laminationType !== 'none') parts.push(`laminated ${$('lamination').selectedOptions[0].text.toLowerCase()}`);
        if (job.foldingType === 'yes' && product === 'flyers') parts.push('folded');
        return parts.join(', ');
    }

    function init() {
        $('draftBanner').hidden = !P.draft;
        $('ratesDate').textContent = `Rates updated ${P.generated}.`;
        fillStocks($('stock'), '', defaultStock());
        fillStocks($('coverStock'), '', '', 'Same as inner paper (self cover)');
        $('stockFilter').addEventListener('input', () => { fillStocks($('stock'), $('stockFilter').value, $('stock').value); update(); });
        $('spec').addEventListener('input', e => { if (e.target.id !== 'stockFilter') update(); });
        $('spec').addEventListener('change', e => { if (e.target.id !== 'stockFilter') update(); });
        $('copy').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(lastSummary); $('copied').textContent = 'Copied. Paste into your email or notes.'; }
            catch { $('copied').textContent = 'Copy failed. Select the text manually.'; }
        });
        selectProduct('flyers');
    }
    init();
})();
