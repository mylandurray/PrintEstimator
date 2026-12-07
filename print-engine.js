/* Pure costing rules, shared by the browser and regression tests. */
(function (root) {
    'use strict';
    function fit(sheet, item, margin, gutter) {
        if (![sheet?.width, sheet?.height, item?.width, item?.height].every(v => Number.isFinite(v) && v > 0) ||
            ![margin, gutter].every(v => Number.isFinite(v) && v >= 0)) return { ups: 0, cols: 0, rows: 0 };
        const width = sheet.width - 2 * margin, height = sheet.height - 2 * margin;
        if (width <= 0 || height <= 0) return { ups: 0, cols: 0, rows: 0 };
        const layouts = [item, { width: item.height, height: item.width }].map(size => {
            const cols = Math.floor((width + gutter) / (size.width + gutter));
            const rows = Math.floor((height + gutter) / (size.height + gutter));
            return { cols, rows, ups: cols * rows, ...size };
        });
        return layouts.sort((a, b) => b.ups - a.ups)[0];
    }
    function number(value, name, min = 0, integer = false) {
        if (!Number.isFinite(value) || value < min || (integer && !Number.isSafeInteger(value)))
            throw new Error(`${name} must be ${integer ? 'a whole number' : 'a number'} of at least ${min}.`);
        return value;
    }
    function baseEstimate(job, settings, sizes) {
        const quantity = number(job.quantity, 'Quantity', 1, true);
        if (quantity > 10000000) throw new Error('Quantity must be no more than 10,000,000.');
        for (const [key, value] of Object.entries(settings)) number(value, `Setting ${key}`);
        const stock = job.stock;
        const validateStock = s => {
            if (!s || !['SRA3', 'SRA2', 'SRA1', 'A3', 'A2'].includes(s.size)) throw new Error('Select a valid paper stock.');
            number(s.price, 'Stock price');
        };
        validateStock(stock);
        if (!['Pages', 'Cards', 'Books', 'Documents'].includes(job.jobType)) throw new Error('Select a job type.');
        if (!['Colour', 'BandW'].includes(job.printType)) throw new Error('Select a print type.');
        if (!['none', 'single', 'double'].includes(job.laminationType)) throw new Error('Select a lamination option.');
        const item = job.jobType === 'Cards' && !job.cardSizing ? { width: 85, height: 55 } : job.finished;
        number(item?.width, 'Finished width', 1);
        number(item?.height, 'Finished height', 1);
        // A-series stock is cut to A3; SRA-series stock is cut to SRA3.
        const press = s => sizes[s.size.startsWith('SRA') ? 'SRA3' : 'A3'];
        const yieldFrom = s => fit(sizes[s.size], press(s), 0, 0).ups;
        const sheets = (count, s) => {
            const yieldCount = yieldFrom(s);
            if (!yieldCount) throw new Error('Stock dimensions cannot supply a press sheet.');
            return Math.ceil(count / yieldCount);
        };
        const layoutFor = (s, shape) => {
            const layout = fit(press(s), shape, settings.sheetMargin, settings.itemGutter);
            if (!layout.ups) throw new Error('The finished item does not fit the printable sheet. Choose a smaller size or review margins.');
            return layout;
        };
        let pressSheets, purchasedSheets, clicks, paper, binding = 0, lamSheets, detail, layout, printCost;
        const warnings = [];
        const rate = type => {
            if (!['Colour', 'BandW'].includes(type)) throw new Error('Select a valid print colour.');
            return type === 'Colour' ? settings.colourClick : settings.bwClick;
        };
        if (job.jobType === 'Books') {
            number(job.pageCount, 'Page count', 4, true);
            const pageStep = job.bindingType === 'saddle' ? 4 : job.bindingType === 'wiro' && job.innerSides === 1 ? 1 : 2;
            if (job.pageCount > 10000 || job.pageCount % pageStep) throw new Error(`Book page count must be a multiple of ${pageStep}, including four cover pages (maximum 10,000).`);
            if (!['saddle', 'pur', 'wiro'].includes(job.bindingType)) throw new Error('Select a binding type.');
            const cover = job.coverStock || stock;
            validateStock(cover);
            // Folded books use spreads; wiro uses individual duplex leaves.
            const spine = job.spineWidth ?? 0;
            number(spine, 'Spine width');
            const shape = job.bindingType === 'saddle' ? { width: item.width * 2, height: item.height } : item;
            layout = layoutFor(stock, shape);
            const coverShape = job.bindingType === 'pur' ? { width: item.width * 2 + spine, height: item.height } : shape;
            const coverLayout = layoutFor(cover, coverShape);
            const innerSides = job.bindingType === 'wiro' ? (job.innerSides ?? 2) : 2;
            if (![1, 2].includes(innerSides)) throw new Error('Select one or two inner printed sides.');
            const coverSides = job.coverSides ?? 2;
            if (![1, 2].includes(coverSides)) throw new Error('Select one or two cover printed sides.');
            const pagesPerPiece = job.bindingType === 'saddle' ? 4 : innerSides;
            // Round each distinct signature/leaf separately: spare positions cannot replace another signature.
            const innerPress = ((job.pageCount - 4) / pagesPerPiece) * Math.ceil(quantity / layout.ups);
            const coverPress = (job.bindingType === 'wiro' ? 2 : 1) * Math.ceil(quantity / coverLayout.ups);
            const innerPurchased = sheets(innerPress, stock), coverPurchased = sheets(coverPress, cover);
            purchasedSheets = innerPurchased + coverPurchased;
            paper = innerPurchased * stock.price + coverPurchased * cover.price;
            pressSheets = innerPress + coverPress;
            clicks = innerPress * innerSides + coverPress * coverSides;
            printCost = innerPress * innerSides * rate(job.printType) + coverPress * coverSides * rate(job.coverPrintType || job.printType);
            lamSheets = coverPress;
            binding = job.bindingType === 'saddle' ? (quantity <= 50 ? (settings.saddleSmall ?? 60) : quantity <= 150 ? (settings.saddleMedium ?? 120) : quantity * (settings.saddleLarge ?? .8))
                : job.bindingType === 'pur' ? (quantity <= 50 ? (settings.purSmall ?? 90) : quantity <= 100 ? (settings.purMedium ?? 140) : (settings.purMedium ?? 140) + (quantity - 100) * settings.pur)
                : quantity * settings.wiro;
            detail = `Inner: ${innerPurchased} ${stock.size} sheets; cover: ${coverPurchased} ${cover.size} sheets. ${pressSheets} press sheets.`;
            if (job.bindingType === 'pur') warnings.push(spine === 0 ? 'Enter the PUR spine width before relying on this cost.' : 'Confirm PUR spine width and binding allowances.');
            if (job.bindingType === 'wiro') warnings.push('Wiro rate assumes standard wire and two matching paper covers; check unusual thickness or covers.');
            if (job.bindingType === 'saddle' && job.pageCount > 64) warnings.push('Check saddle-stitch capacity for this page count and stock.');
        } else if (job.jobType === 'Documents') {
            number(job.pageCount, 'Printed pages per set', 1, true);
            if (job.pageCount > 10000) throw new Error('Use no more than 10,000 pages per set.');
            if (![1, 2].includes(job.sidesPerSheet)) throw new Error('Select one or two printed sides.');
            if (!['no', 'yes'].includes(job.staplingType ?? 'no')) throw new Error('Select set finishing.');
            layout = layoutFor(stock, item);
            const leaves = Math.ceil(job.pageCount / job.sidesPerSheet);
            const perLeaf = Math.ceil(quantity / layout.ups);
            pressSheets = leaves * perLeaf;
            purchasedSheets = sheets(pressSheets, stock);
            clicks = job.pageCount * perLeaf;
            paper = purchasedSheets * stock.price;
            lamSheets = pressSheets;
            binding = quantity * (settings.collatingPerSet ?? 0);
            if (job.staplingType === 'yes') {
                if (!(settings.staplingPerSet > 0)) throw new Error('Set your stapling rate in Settings before selecting stapling.');
                binding += quantity * settings.staplingPerSet;
                warnings.push('Confirm staple capacity for the sheet count and stock.');
            }
            detail = `${quantity} collated sets; ${job.pageCount} printed pages and ${leaves} leaves per set; ${pressSheets} press sheets. ${job.staplingType === 'yes' ? 'Stapled.' : 'Loose.'}`;
        } else {
            if (![1, 2].includes(job.sidesPerSheet)) throw new Error('Select one or two printed sides.');
            layout = layoutFor(stock, item);
            pressSheets = Math.ceil(quantity / layout.ups);
            purchasedSheets = sheets(pressSheets, stock);
            clicks = pressSheets * job.sidesPerSheet;
            paper = purchasedSheets * stock.price;
            lamSheets = pressSheets;
            detail = `${purchasedSheets} ${stock.size} sheets @ €${stock.price.toFixed(3)}; ${pressSheets} press sheets, ${layout.ups} items per sheet.`;
        }
        const click = printCost ?? clicks * rate(job.printType);
        const lamination = job.laminationType === 'none' ? 0 : lamSheets * (job.laminationType === 'single' ? settings.singleLam : settings.doubleLam);
        const creasing = ['Pages', 'Cards'].includes(job.jobType) && job.creasingType === 'yes' ? Math.max(settings.creasingMin, quantity / 1000 * settings.creasingPer1000) : 0;
        const extraDetails = (job.extras || []).map(extra => {
            number(extra.cost, 'Extra cost');
            if (!['unit', 'sheet', 'press', 'job'].includes(extra.applyTo)) throw new Error('Choose how to apply each extra.');
            const count = { unit: quantity, sheet: purchasedSheets, press: pressSheets, job: 1 }[extra.applyTo];
            return { ...extra, count, total: count * extra.cost };
        });
        const extras = extraDetails.reduce((sum, extra) => sum + extra.total, 0);
        let folding = 0;
        if (job.jobType === 'Pages' && job.foldingType === 'yes') {
            if (!settings.foldingMin && !settings.foldingPer1000) throw new Error('Set your folding rates in Settings before adding folding.');
            folding = Math.max(settings.foldingMin || 0, quantity / 1000 * (settings.foldingPer1000 || 0));
            warnings.push('Size must be the open, flat leaflet size. Folding uses the standard preset rate.');
        }
        const costs = { paper, click, lamination, binding, cutting: job.cuttingType === 'no' ? 0 : settings.cuttingCost, creasing, folding, extras };
        // Sum displayed line totals so the printed breakdown reconciles exactly.
        for (const key of Object.keys(costs)) costs[key] = Math.round((costs[key] + Number.EPSILON) * 100) / 100;
        const total = Math.round(Object.values(costs).reduce((a, b) => a + b, 0) * 100) / 100;
        if (!Number.isFinite(total) || total > 1e12) throw new Error('Estimate exceeds the supported cost range. Review your inputs.');
        return { ...costs, total, unit: total / quantity, clicks, pressSheets, purchasedSheets, lamSheets, detail, layout, extraDetails, warnings };
    }
    // Optional production controls are kept outside legacy costing so old snapshots remain reproducible.
    function estimate(job, settings, sizes) {
        const o = job.production;
        if (!o) return baseEstimate(job, settings, sizes);
        number(job.quantity, 'Quantity', 1, true);
        if (job.quantity > 10000000) throw new Error('Quantity must be no more than 10,000,000.');
        if (!job.stock) throw new Error('Select a main paper stock before quoting.');
        const n = (key, fallback = 0, integer = false) => number(o[key] ?? fallback, key, 0, integer);
        const waste = n('spoilagePercent');
        if (waste > 100) throw new Error('Spoilage must be between 0 and 100%.');
        const designs = job.jobType === 'Cards' ? n('designCount', 1, true) : 1;
        if (designs < 1 || job.quantity % designs) throw new Error('Total quantity must divide equally between the number of business-card designs. Quote unequal runs separately.');
        let shape = job.finished;
        if (job.category === 'greetings' && o.cardFormat !== 'flat') {
            if (!['foldWidth', 'foldHeight'].includes(o.cardFormat)) throw new Error('Choose a greeting-card format.');
            shape = {width: shape.width * (o.cardFormat === 'foldWidth' ? 2 : 1), height: shape.height * (o.cardFormat === 'foldHeight' ? 2 : 1)};
            if (job.creasingType !== 'yes' || job.foldingType !== 'yes') throw new Error('Folded greeting cards require creasing and folding. Choose flat if supplied unfolded.');
        }
        const creaseCount = job.creasingType === 'yes' ? n('creaseCount', 1, true) : 0;
        if (job.creasingType === 'yes' && creaseCount < 1) throw new Error('Enter at least one crease.');
        const localRates = {...settings};
        if (job.laminationType !== 'none' && o.laminationFilm && o.laminationFilm !== 'standard') {
            localRates.singleLam = n('filmSingleRate'); localRates.doubleLam = n('filmDoubleRate');
            if (!(job.laminationType === 'single' ? localRates.singleLam : localRates.doubleLam)) throw new Error('Enter a rate for the selected lamination film.');
        }
        if (job.foldingType === 'yes' && o.foldStyle !== 'standard') {
            if (!['half', 'roll', 'z', 'gate', 'custom'].includes(o.foldStyle)) throw new Error('Choose a fold style.');
            localRates.foldingMin = n('foldMinimum'); localRates.foldingPer1000 = n('foldPer1000');
            if (!localRates.foldingMin && !localRates.foldingPer1000) throw new Error('Enter a rate for the selected fold.');
        }
        if (job.jobType === 'Books' && job.bindingType === 'pur' && !(job.spineWidth > 0)) throw new Error('Enter the PUR spine width before quoting.');
        const template = {...job, production: undefined, finished: shape, extras: [], cuttingType:'no'};
        const sections = job.jobType === 'Documents' && o.sections?.length ? o.sections : [null];
        if (!Array.isArray(sections) || sections.length > 100) throw new Error('Use no more than 100 document sections.');
        const keys = ['paper','click','lamination','binding','creasing','folding','pressSheets','purchasedSheets','clicks','lamSheets'];
        const result = Object.fromEntries(keys.map(k => [k,0]));
        const notes = [], warnings = [];
        let documentPages = 0;
        for (const [sectionIndex,section] of sections.entries()) {
            const part = {...template, quantity: job.quantity / designs};
            if (section) {
                part.stock = section.stock;
                part.pageCount = section.pages;
                part.sidesPerSheet = section.sides;
                part.printType = section.printType === 'Mixed' ? 'BandW' : section.printType;
            }
            if (job.jobType === 'Documents') {
                part.staplingType = 'no';
                documentPages += part.pageCount;
            }
            const rates = job.jobType === 'Documents' ? {...localRates, collatingPerSet:0} : localRates;
            const base = baseEstimate(part, rates, sizes);
            const allowance = part.quantity * waste / 100;
            const run = {...part, quantity: part.quantity + Math.ceil(allowance - Number.EPSILON * Math.max(1,allowance) * 4)};
            const printed = baseEstimate(run, rates, sizes);
            // Waste is an allowance for paper and printing, not extra delivered finishing or supplies.
            base.paper = printed.paper; base.click = printed.click;
            base.pressSheets = printed.pressSheets; base.purchasedSheets = printed.purchasedSheets; base.clicks = printed.clicks;
            const mixed = section ? section.printType === 'Mixed' : o.mixedPrinting === 'yes';
            if (mixed) {
                if (!['Books','Documents'].includes(job.jobType)) throw new Error('Mixed printing is available for books and document sets.');
                const count = number(section ? section.colourCount : n('colourCount',0,true), 'Colour page/form count', 0, true);
                const perForm = Math.ceil(run.quantity / base.layout.ups);
                if (job.jobType === 'Documents') {
                    if (count > part.pageCount) throw new Error('Colour pages cannot exceed printed pages.');
                    base.click = perForm * (count * settings.colourClick + (part.pageCount-count) * settings.bwClick);
                } else {
                    const forms = (part.pageCount - 4) / (part.bindingType === 'saddle' ? 2 : 1);
                    if (count > forms) throw new Error('Colour inner forms exceed the available printed inner forms.');
                    const originalInner = forms * perForm * (part.printType === 'Colour' ? settings.colourClick : settings.bwClick);
                    base.click = printed.click - originalInner + perForm * (count*settings.colourClick + (forms-count)*settings.bwClick);
                    warnings.push('Mixed book printing assumes identical pages are repeated in each imposed position. Confirm colour forms against the imposed job; any form containing colour uses a colour click.');
                }
            }
            if (job.jobType === 'Documents' && o.laminationScope === 'outer') {
                const leaves = Math.ceil(part.pageCount / part.sidesPerSheet);
                const selectedLeaves = sections.length === 1 ? Math.min(2,leaves) : (sectionIndex === 0 ? 1 : 0) + (sectionIndex === sections.length-1 ? 1 : 0);
                base.lamSheets = selectedLeaves * Math.ceil(part.quantity/base.layout.ups);
                base.lamination = part.laminationType === 'none' ? 0 : base.lamSheets * (part.laminationType === 'single' ? localRates.singleLam : localRates.doubleLam);
            }
            if (['Pages','Cards'].includes(job.jobType) && job.sidesPerSheet === 2 && o.reversePrintType && o.reversePrintType !== 'same') {
                if (!['Colour','BandW'].includes(o.reversePrintType)) throw new Error('Choose reverse-side printing.');
                base.click = printed.pressSheets * ((job.printType === 'Colour' ? settings.colourClick : settings.bwClick) + (o.reversePrintType === 'Colour' ? settings.colourClick : settings.bwClick));
            }
            for (const key of keys) result[key] += base[key] * designs;
            result.layout = base.layout;
            notes.push(section ? `${section.name || 'Section'}: ${part.pageCount} pages; ${printed.purchasedSheets} ${part.stock.size} stock sheets, ${printed.pressSheets} press sheets including spoilage.` : printed.detail);
            warnings.push(...base.warnings);
        }
        if (documentPages > 10000) throw new Error('Document sections exceed 10,000 printed pages per set.');
        if (job.jobType === 'Documents') {
            result.binding = job.quantity * (settings.collatingPerSet ?? 0);
            if (job.staplingType === 'yes') {
                const staples = n('stapleCount',1,true);
                if (staples < 1 || staples > 2 || !(settings.staplingPerSet > 0)) throw new Error('Choose one or two staples and configure the one-staple rate in Settings.');
                result.binding += job.quantity * settings.staplingPerSet * staples;
                warnings.push('Confirm staple capacity for the complete set, including inserts.');
            }
        }
        result.creasing *= creaseCount || 1;
        result.cutting = job.cuttingType === 'no' ? 0 : settings.cuttingCost;
        const charged = (enabled, cost, label, count) => {
            if (!enabled) return 0;
            const value = n(cost);
            if (!value) throw new Error(`Enter a unit cost for ${label}.`);
            return value * count;
        };
        result.supplies = charged(job.category === 'greetings' && o.envelopes === 'yes','envelopeCost','envelopes',job.quantity)
            + charged(o.packing === 'yes','packingCost','packing',job.quantity)
            + charged(['Books','Documents'].includes(job.jobType) && o.inserts === 'yes','insertCost','ready-printed inserts / special covers',job.quantity);
        result.finishing = charged(job.jobType === 'Documents' && o.punching !== 'none','punchCost','hole punching per set',job.quantity);
        result.setup = n('setupMinutes') / 60 * n('hourlyRate') + n('setupFixed');
        if (n('setupMinutes') && !n('hourlyRate')) throw new Error('Enter an hourly labour rate for setup time.');
        result.extraDetails = (job.extras || []).map(e => {
            number(e.cost,'Extra cost');
            const count = {unit:job.quantity,sheet:result.purchasedSheets,press:result.pressSheets,job:1}[e.applyTo];
            if (!count) throw new Error('Choose a valid extra cost basis.');
            return {...e,count,total:e.cost*count};
        });
        result.extras = result.extraDetails.reduce((sum,e)=>sum+e.total,0);
        const costKeys = ['paper','click','lamination','binding','creasing','folding','cutting','supplies','finishing','setup','extras'];
        const round = v => Math.round((v+Number.EPSILON)*100)/100;
        for (const k of costKeys) result[k] = round(result[k]);
        result.total = round(costKeys.reduce((sum,k)=>sum+result[k],0));
        if (!Number.isFinite(result.total) || result.total > 1e12) throw new Error('Estimate exceeds the supported cost range.');
        result.unit = result.total/job.quantity;
        const markup = n('markupPercent'), vat = n('vatPercent'), delivery = n('deliveryCost');
        if (markup > 1000 || vat > 100) throw new Error('Review markup (maximum 1,000%) and VAT (maximum 100%).');
        result.markup = round(result.total*markup/100); result.delivery = round(delivery);
        result.subtotal = round(result.total+result.markup+delivery);
        result.vat = round(result.subtotal*vat/100); result.sellingTotal = round(result.subtotal+result.vat);
        if (!Number.isFinite(result.sellingTotal) || result.sellingTotal > 1e12) throw new Error('Selling price exceeds the supported cost range.');
        result.detail = notes.join(' ') + ` ${designs} design(s); ${designs > 1 ? 'quantities above are per design. ' : ''}Total production: ${result.purchasedSheets} stock sheets, ${result.pressSheets} press sheets. Paper/printing spoilage allowance: ${waste}%.`;
        result.warnings = [...new Set(warnings)].filter(w=>!w.startsWith('Size must be the open'));
        if (job.foldingType === 'yes') result.warnings.push(job.category === 'greetings' && o.cardFormat !== 'flat' ? `Open print size: ${shape.width} x ${shape.height} mm.` : 'Folding uses the entered open size. Confirm the selected fold rate.');
        return result;
    }
    const api = { fit, estimate };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.PrintEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
