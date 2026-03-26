(function () {
    const builtInFallbackConfig = {
        projectUrl: 'https://votcwhpxnnfzuakojvun.supabase.co',
        publishableKey: 'sb_publishable_CCb--UZBVKkQw5u3lUFpCg_0Bk1kU0X',
        publishedTable: 'dashboard_documents',
        draftTable: 'dashboard_drafts',
        adminTable: 'dashboard_admins',
        slug: 'customer-center-feb-report',
        title: '2月客服中心月报-看板'
    };
    const storageConfig = Object.assign(
        {},
        builtInFallbackConfig,
        window.DASHBOARD_EDITOR_SHARED_CONFIG || {},
        window.DASHBOARD_EDITOR_PAGE_CONFIG || {},
        window.DASHBOARD_EDITOR_CONFIG || {}
    );

    const localDraftKey = `dashboard-editable:${storageConfig.slug}:draft`;
    const datasetOrder = [
        ['serviceOverviewData', '服务总览'],
        ['progressData', '结案进度'],
        ['complaintRegionPageData', '投诉区域子页'],
        ['businessAnalysisData', '业务分析'],
        ['vocWordCloudData', 'VOC 词云'],
        ['dealerIssueDistributionData', '经销商分布'],
        ['dealerIssuePageMeta', '经销商页面文案'],
        ['appendixData', '附录明细']
    ];

    let supabaseClient = null;
    let statusNode = null;
    let panelNode = null;
    let toggleNode = null;
    let editorNodes = {};
    let visualNodes = {};
    let defaultState = null;
    let authState = {
        session: null,
        user: null,
        isAdmin: false
    };

    function deepClone(value) {
        return JSON.parse(JSON.stringify(value ?? null));
    }

    function replaceMutable(target, source) {
        const nextValue = deepClone(source);

        if (Array.isArray(target)) {
            target.splice(0, target.length, ...(Array.isArray(nextValue) ? nextValue : []));
            return;
        }

        Object.keys(target).forEach((key) => delete target[key]);
        if (nextValue && typeof nextValue === 'object') {
            Object.assign(target, nextValue);
        }
    }

    function collectCurrentState() {
        return {
            serviceOverviewData: deepClone(serviceOverviewData),
            progressData: deepClone(progressData),
            complaintRegionPageData: deepClone(complaintRegionPageData),
            businessAnalysisData: deepClone(businessAnalysisData),
            vocWordCloudData: deepClone(vocWordCloudData),
            dealerIssueDistributionData: deepClone(dealerIssueDistributionData || window.dealerRegionBoardData || {}),
            dealerIssuePageMeta: typeof dealerIssuePageMeta !== 'undefined' ? deepClone(dealerIssuePageMeta) : {},
            appendixData: deepClone(window.appendixData || {})
        };
    }

    function currentUserEmail() {
        return authState.user?.email || '';
    }

    function parseNumberInput(value, fallback) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : (fallback ?? 0);
    }

    function parseJsonOrFallback(raw, fallbackValue) {
        try {
            return JSON.parse(raw);
        } catch (error) {
            return deepClone(fallbackValue);
        }
    }

    function getDatasetSnapshot(key) {
        const fallbackState = collectCurrentState();
        const fallbackValue = fallbackState[key];
        const node = editorNodes[key];

        if (!node || !node.value.trim()) {
            return deepClone(fallbackValue);
        }

        return parseJsonOrFallback(node.value, fallbackValue);
    }

    function getSqlTemplate() {
        return [
            "create table if not exists public.dashboard_admins (",
            "  email text primary key,",
            "  is_active boolean not null default true,",
            "  created_at timestamptz not null default timezone('utc', now())",
            ");",
            "",
            "create table if not exists public.dashboard_documents (",
            "  slug text primary key,",
            "  title text not null,",
            "  payload jsonb not null default '{}'::jsonb,",
            "  published_by text,",
            "  published_at timestamptz not null default timezone('utc', now()),",
            "  created_at timestamptz not null default timezone('utc', now()),",
            "  updated_at timestamptz not null default timezone('utc', now())",
            ");",
            "",
            "alter table public.dashboard_documents add column if not exists published_by text;",
            "alter table public.dashboard_documents add column if not exists published_at timestamptz not null default timezone('utc', now());",
            "",
            "create table if not exists public.dashboard_drafts (",
            "  slug text primary key,",
            "  title text not null,",
            "  payload jsonb not null default '{}'::jsonb,",
            "  updated_by text,",
            "  created_at timestamptz not null default timezone('utc', now()),",
            "  updated_at timestamptz not null default timezone('utc', now())",
            ");",
            "",
            "create or replace function public.set_dashboard_updated_at()",
            "returns trigger",
            "language plpgsql",
            "as $$",
            "begin",
            "  new.updated_at = timezone('utc', now());",
            "  return new;",
            "end;",
            "$$;",
            "",
            "drop trigger if exists trg_dashboard_documents_updated_at on public.dashboard_documents;",
            "create trigger trg_dashboard_documents_updated_at",
            "before update on public.dashboard_documents",
            "for each row",
            "execute function public.set_dashboard_updated_at();",
            "",
            "drop trigger if exists trg_dashboard_drafts_updated_at on public.dashboard_drafts;",
            "create trigger trg_dashboard_drafts_updated_at",
            "before update on public.dashboard_drafts",
            "for each row",
            "execute function public.set_dashboard_updated_at();",
            "",
            "create or replace function public.is_dashboard_admin()",
            "returns boolean",
            "language sql",
            "stable",
            "as $$",
            "  select exists (",
            "    select 1",
            "    from public.dashboard_admins",
            "    where lower(email) = lower(coalesce(auth.jwt()->>'email', ''))",
            "      and is_active = true",
            "  );",
            "$$;",
            "",
            "alter table public.dashboard_admins enable row level security;",
            "alter table public.dashboard_drafts enable row level security;",
            "",
            "alter table public.dashboard_documents enable row level security;",
            "",
            "drop policy if exists dashboard_documents_select_public on public.dashboard_documents;",
            "create policy dashboard_documents_select_public",
            "on public.dashboard_documents",
            "for select",
            "to anon, authenticated",
            "using (true);",
            "",
            "drop policy if exists dashboard_documents_admin_write on public.dashboard_documents;",
            "create policy dashboard_documents_admin_write",
            "on public.dashboard_documents",
            "for all",
            "to authenticated",
            "using (public.is_dashboard_admin())",
            "with check (public.is_dashboard_admin());",
            "",
            "drop policy if exists dashboard_drafts_admin_select on public.dashboard_drafts;",
            "create policy dashboard_drafts_admin_select",
            "on public.dashboard_drafts",
            "for select",
            "to authenticated",
            "using (public.is_dashboard_admin());",
            "",
            "drop policy if exists dashboard_drafts_admin_write on public.dashboard_drafts;",
            "create policy dashboard_drafts_admin_write",
            "on public.dashboard_drafts",
            "for all",
            "to authenticated",
            "using (public.is_dashboard_admin())",
            "with check (public.is_dashboard_admin());",
            "",
            "drop policy if exists dashboard_admins_self_select on public.dashboard_admins;",
            "create policy dashboard_admins_self_select",
            "on public.dashboard_admins",
            "for select",
            "to authenticated",
            "using (lower(email) = lower(coalesce(auth.jwt()->>'email', '')));"
        ].join('\n');
    }

    function setStatus(message, tone) {
        if (!statusNode) return;
        statusNode.textContent = message;
        statusNode.dataset.tone = tone || 'neutral';
    }

    function requireAdmin(actionLabel) {
        if (authState.isAdmin) {
            return true;
        }
        setStatus(actionLabel + '需要管理员登录。', 'error');
        panelNode.classList.add('open');
        return false;
    }

    function createClient() {
        if (supabaseClient || !window.supabase) return supabaseClient;
        supabaseClient = window.supabase.createClient(storageConfig.projectUrl, storageConfig.publishableKey, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        });
        return supabaseClient;
    }

    function refreshDashboard() {
        if (typeof renderServiceOverview === 'function') renderServiceOverview();
        if (typeof renderBusinessAnalysis === 'function') renderBusinessAnalysis();
        if (typeof renderRegionDealerCards === 'function') renderRegionDealerCards();
        if (typeof renderRegionDealerDetails === 'function') renderRegionDealerDetails();
        if (typeof renderStoreRegionData === 'function') renderStoreRegionData();
        if (typeof renderProgressGrid === 'function') renderProgressGrid();
        if (typeof renderVocWordCloud === 'function') renderVocWordCloud();
        if (typeof renderDealerIssuePage === 'function') renderDealerIssuePage((dealerIssueState && dealerIssueState.region) || 'ALL');
        if (typeof renderAppendixData === 'function' && window.appendixData && Object.keys(window.appendixData).length) {
            renderAppendixData();
        }
        if (typeof syncBusinessAnalysisFromHash === 'function') syncBusinessAnalysisFromHash();
    }

    function applyState(nextState, options) {
        const config = options || {};
        if (nextState.serviceOverviewData) replaceMutable(serviceOverviewData, nextState.serviceOverviewData);
        if (nextState.progressData) replaceMutable(progressData, nextState.progressData);
        if (nextState.complaintRegionPageData) replaceMutable(complaintRegionPageData, nextState.complaintRegionPageData);
        if (nextState.businessAnalysisData) replaceMutable(businessAnalysisData, nextState.businessAnalysisData);
        if (nextState.vocWordCloudData) replaceMutable(vocWordCloudData, nextState.vocWordCloudData);

        if (Object.prototype.hasOwnProperty.call(nextState, 'dealerIssueDistributionData')) {
            dealerIssueDistributionData = deepClone(nextState.dealerIssueDistributionData || {});
            window.dealerRegionBoardData = deepClone(dealerIssueDistributionData);
        }

        if (Object.prototype.hasOwnProperty.call(nextState, 'dealerIssuePageMeta')) {
            try {
                if (typeof dealerIssuePageMeta !== 'undefined') {
                    replaceMutable(dealerIssuePageMeta, nextState.dealerIssuePageMeta || {});
                }
            } catch (error) {
                console.warn('dealerIssuePageMeta apply failed', error);
            }
        }

        if (Object.prototype.hasOwnProperty.call(nextState, 'appendixData')) {
            window.appendixData = deepClone(nextState.appendixData || {});
        }

        refreshDashboard();
        if (!config.skipPopulate) populateEditorsFromState();
        if (!config.skipDraftSave) persistLocalDraft(collectCurrentState());
    }

    function readEditors() {
        const payload = {};
        const errors = [];

        datasetOrder.forEach(([key, label]) => {
            const node = editorNodes[key];
            if (!node) return;
            const raw = node.value.trim();
            if (!raw) {
                payload[key] = key === 'appendixData' ? {} : Array.isArray(defaultState[key]) ? [] : {};
                return;
            }

            try {
                payload[key] = JSON.parse(raw);
            } catch (error) {
                errors.push(label + ' JSON 格式错误：' + error.message);
            }
        });

        return { payload, errors };
    }

    function populateEditorsFromState() {
        const snapshot = collectCurrentState();
        datasetOrder.forEach(([key]) => {
            if (editorNodes[key]) {
                editorNodes[key].value = JSON.stringify(snapshot[key] ?? {}, null, 2);
            }
        });
        populateVisualEditorsFromState(snapshot);
    }

    function createVisualRow(label, fields, options) {
        const config = options || {};
        const row = document.createElement('div');
        row.className = 'dashboard-editor-row';

        const fieldsNode = document.createElement('div');
        fieldsNode.className = 'dashboard-editor-row-fields';

        fields.forEach((field) => {
            const wrapper = document.createElement('label');
            wrapper.className = 'dashboard-editor-field';

            const title = document.createElement('span');
            title.textContent = field.label;

            const input = document.createElement(field.type === 'textarea' ? 'textarea' : 'input');
            if (field.type !== 'textarea') {
                input.type = field.type || 'text';
            }
            input.value = field.value ?? '';
            input.dataset.field = field.name;
            if (field.placeholder) input.placeholder = field.placeholder;
            if (field.step) input.step = field.step;
            if (field.min !== undefined) input.min = field.min;
            if (field.rows) input.rows = field.rows;

            wrapper.appendChild(title);
            wrapper.appendChild(input);
            fieldsNode.appendChild(wrapper);
        });

        row.appendChild(fieldsNode);

        if (config.removable !== false) {
            const removeButton = document.createElement('button');
            removeButton.type = 'button';
            removeButton.className = 'dashboard-editor-mini danger';
            removeButton.dataset.action = 'remove-row';
            removeButton.textContent = '删除';
            row.appendChild(removeButton);
        }

        return row;
    }

    function renderCollectionRows(container, rows, factory) {
        if (!container) return;
        container.innerHTML = '';

        rows.forEach((item) => {
            container.appendChild(factory(item));
        });

        if (!rows.length) {
            const emptyNode = document.createElement('div');
            emptyNode.className = 'dashboard-editor-empty';
            emptyNode.textContent = '暂无数据，点击“新增”开始填写。';
            container.appendChild(emptyNode);
        }
    }

    function buildServiceOverviewFromForm() {
        const base = getDatasetSnapshot('serviceOverviewData') || {};
        const channels = Array.from(visualNodes.channelsContainer?.querySelectorAll('.dashboard-editor-row') || []).map((row) => ({
            key: row.querySelector('[data-field="key"]')?.value.trim() || '',
            label: row.querySelector('[data-field="label"]')?.value.trim() || '',
            count: parseNumberInput(row.querySelector('[data-field="count"]')?.value, 0),
            color: row.querySelector('[data-field="color"]')?.value.trim() || '#17375e',
            note: row.querySelector('[data-field="note"]')?.value.trim() || '',
            icon: row.querySelector('[data-field="icon"]')?.value.trim() || ''
        })).filter((item) => item.label);

        return Object.assign({}, base, {
            total: parseNumberInput(visualNodes.overviewTotal?.value, base.total || 0),
            consult: parseNumberInput(visualNodes.overviewConsult?.value, base.consult || 0),
            complaint: parseNumberInput(visualNodes.overviewComplaint?.value, base.complaint || 0),
            periodLabel: visualNodes.overviewPeriod?.value.trim() || '',
            sourceLabel: visualNodes.overviewSource?.value.trim() || '',
            channels: channels
        });
    }

    function buildProgressDataFromForm() {
        return Array.from(visualNodes.progressContainer?.querySelectorAll('.dashboard-editor-row') || []).map((row) => ({
            code: row.querySelector('[data-field="code"]')?.value.trim() || '',
            region: row.querySelector('[data-field="region"]')?.value.trim() || '',
            total: parseNumberInput(row.querySelector('[data-field="total"]')?.value, 0),
            unclosed: parseNumberInput(row.querySelector('[data-field="unclosed"]')?.value, 0),
            rate7: parseNumberInput(row.querySelector('[data-field="rate7"]')?.value, 0),
            rate14: parseNumberInput(row.querySelector('[data-field="rate14"]')?.value, 0)
        })).filter((item) => item.code || item.region);
    }

    function buildVocDataFromForm() {
        return Array.from(visualNodes.vocContainer?.querySelectorAll('.dashboard-editor-row') || []).map((row) => ({
            text: row.querySelector('[data-field="text"]')?.value.trim() || '',
            count: parseNumberInput(row.querySelector('[data-field="count"]')?.value, 0)
        })).filter((item) => item.text);
    }

    function syncOverviewTextareaFromForm() {
        if (!editorNodes.serviceOverviewData || !visualNodes.formRoot) return;
        editorNodes.serviceOverviewData.value = JSON.stringify(buildServiceOverviewFromForm(), null, 2);
    }

    function syncProgressTextareaFromForm() {
        if (!editorNodes.progressData || !visualNodes.formRoot) return;
        editorNodes.progressData.value = JSON.stringify(buildProgressDataFromForm(), null, 2);
    }

    function syncVocTextareaFromForm() {
        if (!editorNodes.vocWordCloudData || !visualNodes.formRoot) return;
        editorNodes.vocWordCloudData.value = JSON.stringify(buildVocDataFromForm(), null, 2);
    }

    function syncBusinessMetaTextareaFromForm() {
        if (!editorNodes.businessAnalysisData || !visualNodes.formRoot) return;
        const base = getDatasetSnapshot('businessAnalysisData') || {};
        const next = Object.assign({}, base, {
            total: parseNumberInput(visualNodes.businessTotal?.value, base.total || 0),
            excluded: {
                label: visualNodes.businessExcludedLabel?.value.trim() || (base.excluded?.label || ''),
                count: parseNumberInput(visualNodes.businessExcludedCount?.value, base.excluded?.count || 0)
            }
        });
        const tabs = Array.from(visualNodes.businessTabsContainer?.querySelectorAll('.dashboard-editor-row') || []).map((row) => ({
            id: row.querySelector('[data-field="id"]')?.value.trim() || '',
            label: row.querySelector('[data-field="label"]')?.value.trim() || '',
            title: row.querySelector('[data-field="title"]')?.value.trim() || '',
            description: row.querySelector('[data-field="description"]')?.value.trim() || '',
            panels: (row.querySelector('[data-field="panels"]')?.value || '').split(',').map((item) => item.trim()).filter(Boolean)
        })).filter((item) => item.id && item.label);
        const cards = Array.from(visualNodes.businessCardsContainer?.querySelectorAll('.dashboard-editor-row') || []).map((row) => ({
            tabId: row.querySelector('[data-field="tabId"]')?.value.trim() || '',
            name: row.querySelector('[data-field="name"]')?.value.trim() || '',
            count: parseNumberInput(row.querySelector('[data-field="count"]')?.value, 0),
            share: parseNumberInput(row.querySelector('[data-field="share"]')?.value, 0),
            desc: row.querySelector('[data-field="desc"]')?.value.trim() || ''
        })).filter((item) => item.tabId && item.name);
        next.tabs = tabs.map((tab) => Object.assign({}, tab, {
            cards: cards.filter((card) => card.tabId === tab.id).map((card) => ({
                name: card.name,
                count: card.count,
                share: card.share,
                desc: card.desc
            }))
        }));
        editorNodes.businessAnalysisData.value = JSON.stringify(next, null, 2);
    }

    function syncComplaintSummaryTextareaFromForm() {
        if (!editorNodes.complaintRegionPageData || !visualNodes.formRoot) return;
        const base = getDatasetSnapshot('complaintRegionPageData') || {};
        Array.from(visualNodes.complaintSummaryContainer?.querySelectorAll('.dashboard-editor-row') || []).forEach((row) => {
            const code = row.querySelector('[data-field="code"]')?.value.trim() || '';
            if (!code) return;
            const existing = deepClone(base[code] || {});
            base[code] = Object.assign({}, existing, {
                label: row.querySelector('[data-field="label"]')?.value.trim() || existing.label || '',
                title: row.querySelector('[data-field="title"]')?.value.trim() || existing.title || '',
                desc: row.querySelector('[data-field="desc"]')?.value.trim() || existing.desc || '',
                summary: Object.assign({}, existing.summary || {}, {
                    total: parseNumberInput(row.querySelector('[data-field="total"]')?.value, existing.summary?.total || 0),
                    unresolved: parseNumberInput(row.querySelector('[data-field="unresolved"]')?.value, existing.summary?.unresolved || 0),
                    rate7: parseNumberInput(row.querySelector('[data-field="rate7"]')?.value, existing.summary?.rate7 || 0),
                    rate14: parseNumberInput(row.querySelector('[data-field="rate14"]')?.value, existing.summary?.rate14 || 0),
                    avgCloseDays: parseNumberInput(row.querySelector('[data-field="avgCloseDays"]')?.value, existing.summary?.avgCloseDays || 0)
                })
            });
        });
        editorNodes.complaintRegionPageData.value = JSON.stringify(base, null, 2);
    }

    function syncDealerRegionTextareaFromForm() {
        if (!editorNodes.dealerIssueDistributionData || !visualNodes.formRoot) return;
        const dataBase = getDatasetSnapshot('dealerIssueDistributionData') || {};
        const metaBase = getDatasetSnapshot('dealerIssuePageMeta') || {};
        Array.from(visualNodes.dealerRegionContainer?.querySelectorAll('.dashboard-editor-row') || []).forEach((row) => {
            const code = row.querySelector('[data-field="code"]')?.value.trim() || '';
            if (!code) return;
            const currentData = deepClone(dataBase[code] || {});
            dataBase[code] = Object.assign({}, currentData, {
                count: parseNumberInput(row.querySelector('[data-field="count"]')?.value, currentData.count || 0),
                dealerCount: parseNumberInput(row.querySelector('[data-field="dealerCount"]')?.value, currentData.dealerCount || 0),
                storeCount: parseNumberInput(row.querySelector('[data-field="storeCount"]')?.value, currentData.storeCount || 0),
                avgClose: parseNumberInput(row.querySelector('[data-field="avgClose"]')?.value, currentData.avgClose || 0)
            });
            metaBase[code] = Object.assign({}, metaBase[code] || {}, {
                label: row.querySelector('[data-field="label"]')?.value.trim() || '',
                title: row.querySelector('[data-field="title"]')?.value.trim() || '',
                desc: row.querySelector('[data-field="desc"]')?.value.trim() || ''
            });
        });
        editorNodes.dealerIssueDistributionData.value = JSON.stringify(dataBase, null, 2);
        if (editorNodes.dealerIssuePageMeta) {
            editorNodes.dealerIssuePageMeta.value = JSON.stringify(metaBase, null, 2);
        }
    }

    function syncAppendixSummaryTextareaFromForm() {
        if (!editorNodes.appendixData || !visualNodes.formRoot) return;
        const base = getDatasetSnapshot('appendixData') || {};
        const next = {};
        Array.from(visualNodes.appendixSummaryContainer?.querySelectorAll('.dashboard-editor-row') || []).forEach((row) => {
            const region = row.querySelector('[data-field="region"]')?.value.trim() || '';
            const dealer = row.querySelector('[data-field="dealer"]')?.value.trim() || '';
            if (!region || !dealer) return;
            const source = (base[region] || []).find((item) => (item['经销商'] || item.name || item.dealer) === dealer) || {};
            if (!next[region]) next[region] = [];
            next[region].push(Object.assign({}, source, {
                name: dealer,
                total: parseNumberInput(row.querySelector('[data-field="total"]')?.value, source.total || 0),
                close_days: row.querySelector('[data-field="closeDays"]')?.value.trim() || '',
                CLOSED_LT_14D: parseNumberInput(row.querySelector('[data-field="closedLt14"]')?.value, source.CLOSED_LT_14D || 0),
                CLOSED_GE_14D: parseNumberInput(row.querySelector('[data-field="closedGe14"]')?.value, source.CLOSED_GE_14D || 0),
                PENDING_NUM: parseNumberInput(row.querySelector('[data-field="pending"]')?.value, source.PENDING_NUM || 0),
                stores: Array.isArray(source.stores) ? source.stores : []
            }));
        });
        editorNodes.appendixData.value = JSON.stringify(Object.keys(next).length ? next : base, null, 2);
    }

    function syncVisualFormsToJson() {
        syncOverviewTextareaFromForm();
        syncProgressTextareaFromForm();
        syncVocTextareaFromForm();
    }

    function createChannelRow(item) {
        return createVisualRow('渠道', [
            { label: 'Key', name: 'key', value: item.key || '', placeholder: 'phone' },
            { label: '名称', name: 'label', value: item.label || '', placeholder: '电话渠道' },
            { label: '数量', name: 'count', type: 'number', step: '1', min: '0', value: item.count ?? 0 },
            { label: '颜色', name: 'color', value: item.color || '#17375e', placeholder: '#17375e' },
            { label: '说明', name: 'note', value: item.note || '', placeholder: '主要进线来源' },
            { label: '图标', name: 'icon', value: item.icon || '', placeholder: '☎' }
        ]);
    }

    function createProgressRow(item) {
        return createVisualRow('进度', [
            { label: '编码', name: 'code', value: item.code || '', placeholder: 'ALL' },
            { label: '区域', name: 'region', value: item.region || '', placeholder: '线下整体' },
            { label: '总量', name: 'total', type: 'number', step: '1', min: '0', value: item.total ?? 0 },
            { label: '未结案', name: 'unclosed', type: 'number', step: '1', min: '0', value: item.unclosed ?? 0 },
            { label: '7天结案率', name: 'rate7', type: 'number', step: '0.1', min: '0', value: item.rate7 ?? 0 },
            { label: '14天结案率', name: 'rate14', type: 'number', step: '0.1', min: '0', value: item.rate14 ?? 0 }
        ]);
    }

    function createVocRow(item) {
        return createVisualRow('词云', [
            { label: '词条', name: 'text', value: item.text || '', placeholder: '服务态度' },
            { label: '频次', name: 'count', type: 'number', step: '1', min: '0', value: item.count ?? 0 }
        ]);
    }

    function createComplaintSummaryRow(item) {
        return createVisualRow('投诉区域', [
            { label: '区域编码', name: 'code', value: item.code || '', placeholder: 'ALL' },
            { label: '区域名称', name: 'label', value: item.label || '', placeholder: '线下整体' },
            { label: '标题', name: 'title', value: item.title || '', placeholder: '线下整体投诉子页面' },
            { label: '总量', name: 'total', type: 'number', step: '1', min: '0', value: item.total ?? 0 },
            { label: '说明', name: 'desc', value: item.desc || '', placeholder: '填写区域说明' },
            { label: '未结案', name: 'unresolved', type: 'number', step: '1', min: '0', value: item.unresolved ?? 0 },
            { label: '7天结案率', name: 'rate7', type: 'number', step: '0.1', min: '0', value: item.rate7 ?? 0 },
            { label: '14天结案率', name: 'rate14', type: 'number', step: '0.1', min: '0', value: item.rate14 ?? 0 },
            { label: '平均结案天数', name: 'avgCloseDays', type: 'number', step: '0.1', min: '0', value: item.avgCloseDays ?? 0 }
        ]);
    }

    function createDealerRegionRow(item) {
        return createVisualRow('经销商区域', [
            { label: '区域编码', name: 'code', value: item.code || '', placeholder: 'ALL' },
            { label: '区域标签', name: 'label', value: item.label || '', placeholder: '线下整体' },
            { label: '页面标题', name: 'title', value: item.title || '', placeholder: '线下整体经销商分布' },
            { label: '客诉总量', name: 'count', type: 'number', step: '1', min: '0', value: item.count ?? 0 },
            { label: '页面说明', name: 'desc', value: item.desc || '', placeholder: '填写区域说明' },
            { label: '经销商数', name: 'dealerCount', type: 'number', step: '1', min: '0', value: item.dealerCount ?? 0 },
            { label: '门店数', name: 'storeCount', type: 'number', step: '1', min: '0', value: item.storeCount ?? 0 },
            { label: '平均结案天数', name: 'avgClose', type: 'number', step: '0.1', min: '0', value: item.avgClose ?? 0 }
        ]);
    }

    function createAppendixSummaryRow(item) {
        return createVisualRow('附录经销商', [
            { label: '区域', name: 'region', value: item.region || '', placeholder: 'OR' },
            { label: '经销商', name: 'dealer', value: item.dealer || '', placeholder: '填写经销商名称' },
            { label: '客诉量', name: 'total', type: 'number', step: '1', min: '0', value: item.total ?? 0 },
            { label: '结案时间', name: 'closeDays', value: item.closeDays ?? '', placeholder: '4.6' },
            { label: '14天内', name: 'closedLt14', type: 'number', step: '1', min: '0', value: item.closedLt14 ?? 0 },
            { label: '14天外', name: 'closedGe14', type: 'number', step: '1', min: '0', value: item.closedGe14 ?? 0 },
            { label: '待处理', name: 'pending', type: 'number', step: '1', min: '0', value: item.pending ?? 0 }
        ]);
    }

    function createBusinessTabRow(item) {
        return createVisualRow('业务 Tab', [
            { label: 'Tab ID', name: 'id', value: item.id || '', placeholder: 'summary' },
            { label: '标签', name: 'label', value: item.label || '', placeholder: '汇总页' },
            { label: '标题', name: 'title', value: item.title || '', placeholder: '2 月业务类型三级下钻总览' },
            { label: 'Panels', name: 'panels', value: Array.isArray(item.panels) ? item.panels.join(', ') : '', placeholder: 'afterSales, preSales' },
            { label: '说明', name: 'description', value: item.description || '', placeholder: '填写本页说明' }
        ]);
    }

    function createBusinessCardRow(item) {
        return createVisualRow('业务 Card', [
            { label: '所属 Tab', name: 'tabId', value: item.tabId || '', placeholder: 'summary' },
            { label: '卡片名称', name: 'name', value: item.name || '', placeholder: '售后' },
            { label: '数量', name: 'count', type: 'number', step: '1', min: '0', value: item.count ?? 0 },
            { label: '占比', name: 'share', type: 'number', step: '0.1', min: '0', value: item.share ?? 0 },
            { label: '说明', name: 'desc', value: item.desc || '', placeholder: '填写卡片说明' }
        ]);
    }

    function populateVisualEditorsFromState(snapshot) {
        if (!visualNodes.formRoot) return;

        const overview = snapshot.serviceOverviewData || {};
        visualNodes.overviewTotal.value = overview.total ?? 0;
        visualNodes.overviewConsult.value = overview.consult ?? 0;
        visualNodes.overviewComplaint.value = overview.complaint ?? 0;
        visualNodes.overviewPeriod.value = overview.periodLabel || '';
        visualNodes.overviewSource.value = overview.sourceLabel || '';
        visualNodes.businessTotal.value = snapshot.businessAnalysisData?.total ?? 0;
        visualNodes.businessExcludedLabel.value = snapshot.businessAnalysisData?.excluded?.label || '';
        visualNodes.businessExcludedCount.value = snapshot.businessAnalysisData?.excluded?.count ?? 0;

        renderCollectionRows(visualNodes.channelsContainer, overview.channels || [], createChannelRow);
        renderCollectionRows(visualNodes.progressContainer, snapshot.progressData || [], createProgressRow);
        renderCollectionRows(visualNodes.complaintSummaryContainer, Object.keys(snapshot.complaintRegionPageData || {}).map((code) => {
            const item = snapshot.complaintRegionPageData[code] || {};
            return {
                code: code,
                label: item.label || '',
                title: item.title || '',
                desc: item.desc || '',
                total: item.summary?.total ?? 0,
                unresolved: item.summary?.unresolved ?? 0,
                rate7: item.summary?.rate7 ?? 0,
                rate14: item.summary?.rate14 ?? 0,
                avgCloseDays: item.summary?.avgCloseDays ?? 0
            };
        }), createComplaintSummaryRow);
        renderCollectionRows(visualNodes.dealerRegionContainer, Object.keys(snapshot.dealerIssueDistributionData || {}).map((code) => {
            const detail = snapshot.dealerIssueDistributionData[code] || {};
            const meta = snapshot.dealerIssuePageMeta?.[code] || {};
            return {
                code: code,
                label: meta.label || '',
                title: meta.title || '',
                desc: meta.desc || '',
                count: detail.count ?? 0,
                dealerCount: detail.dealerCount ?? 0,
                storeCount: detail.storeCount ?? 0,
                avgClose: detail.avgClose ?? 0
            };
        }), createDealerRegionRow);
        renderCollectionRows(visualNodes.businessTabsContainer, snapshot.businessAnalysisData?.tabs || [], createBusinessTabRow);
        renderCollectionRows(visualNodes.businessCardsContainer, (snapshot.businessAnalysisData?.tabs || []).flatMap((tab) => (tab.cards || []).map((card) => Object.assign({ tabId: tab.id }, card))), createBusinessCardRow);
        renderCollectionRows(visualNodes.vocContainer, snapshot.vocWordCloudData || [], createVocRow);
        renderCollectionRows(visualNodes.appendixSummaryContainer, Object.keys(snapshot.appendixData || {}).flatMap((region) => {
            const items = Array.isArray(snapshot.appendixData[region]) ? snapshot.appendixData[region] : [];
            return items.map((item) => ({
                region: region,
                dealer: item['经销商'] || item.name || item.dealer || '',
                total: item['客诉量（件）'] || item.total || item.count || 0,
                closeDays: item['结案时间'] ?? item.close_days ?? '',
                closedLt14: item.CLOSED_LT_14D || 0,
                closedGe14: item.CLOSED_GE_14D || 0,
                pending: item.PENDING_NUM || 0
            }));
        }), createAppendixSummaryRow);
    }

    function refreshFormsFromJson(options) {
        const config = options || {};
        const snapshot = collectCurrentState();
        snapshot.serviceOverviewData = getDatasetSnapshot('serviceOverviewData');
        snapshot.progressData = getDatasetSnapshot('progressData');
        snapshot.vocWordCloudData = getDatasetSnapshot('vocWordCloudData');
        populateVisualEditorsFromState(snapshot);
        if (!config.silent) {
            setStatus('已根据当前 JSON 刷新可视化表单。', 'success');
        }
    }

    function handleVisualInput(event) {
        const target = event.target;
        if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;

        const section = target.closest('[data-visual-section]')?.dataset.visualSection;
        if (section === 'overview' || section === 'channels') {
            syncOverviewTextareaFromForm();
        } else if (section === 'progress') {
            syncProgressTextareaFromForm();
        } else if (section === 'business-meta') {
            syncBusinessMetaTextareaFromForm();
        } else if (section === 'business-tabs' || section === 'business-cards') {
            syncBusinessMetaTextareaFromForm();
        } else if (section === 'complaint-summary') {
            syncComplaintSummaryTextareaFromForm();
        } else if (section === 'dealer-region') {
            syncDealerRegionTextareaFromForm();
        } else if (section === 'voc') {
            syncVocTextareaFromForm();
        } else if (section === 'appendix-summary') {
            syncAppendixSummaryTextareaFromForm();
        }
    }

    function handleVisualClick(event) {
        const button = event.target.closest('button');
        if (!button) return;

        const action = button.dataset.action;
        if (action === 'add-channel') {
            visualNodes.channelsContainer.appendChild(createChannelRow({}));
            syncOverviewTextareaFromForm();
            return;
        }

        if (action === 'add-progress') {
            visualNodes.progressContainer.appendChild(createProgressRow({}));
            syncProgressTextareaFromForm();
            return;
        }

        if (action === 'add-voc') {
            visualNodes.vocContainer.appendChild(createVocRow({}));
            syncVocTextareaFromForm();
            return;
        }

        if (action === 'add-business-tab') {
            visualNodes.businessTabsContainer.appendChild(createBusinessTabRow({}));
            syncBusinessMetaTextareaFromForm();
            return;
        }

        if (action === 'add-business-card') {
            visualNodes.businessCardsContainer.appendChild(createBusinessCardRow({}));
            syncBusinessMetaTextareaFromForm();
            return;
        }

        if (action === 'add-complaint-summary') {
            visualNodes.complaintSummaryContainer.appendChild(createComplaintSummaryRow({}));
            syncComplaintSummaryTextareaFromForm();
            return;
        }

        if (action === 'add-dealer-region') {
            visualNodes.dealerRegionContainer.appendChild(createDealerRegionRow({}));
            syncDealerRegionTextareaFromForm();
            return;
        }

        if (action === 'add-appendix-summary') {
            visualNodes.appendixSummaryContainer.appendChild(createAppendixSummaryRow({}));
            syncAppendixSummaryTextareaFromForm();
            return;
        }

        if (action === 'remove-row') {
            const row = button.closest('.dashboard-editor-row');
            const section = button.closest('[data-visual-section]')?.dataset.visualSection;
            if (row) row.remove();
            if (section === 'channels') {
                syncOverviewTextareaFromForm();
            } else if (section === 'progress') {
                syncProgressTextareaFromForm();
            } else if (section === 'business-meta') {
                syncBusinessMetaTextareaFromForm();
            } else if (section === 'business-tabs' || section === 'business-cards') {
                syncBusinessMetaTextareaFromForm();
            } else if (section === 'complaint-summary') {
                syncComplaintSummaryTextareaFromForm();
            } else if (section === 'dealer-region') {
                syncDealerRegionTextareaFromForm();
            } else if (section === 'voc') {
                syncVocTextareaFromForm();
            } else if (section === 'appendix-summary') {
                syncAppendixSummaryTextareaFromForm();
            }
        }
    }

    function persistLocalDraft(payload) {
        try {
            localStorage.setItem(localDraftKey, JSON.stringify(payload));
        } catch (error) {
            console.warn('local draft save failed', error);
        }
    }

    function loadLocalDraft() {
        try {
            const raw = localStorage.getItem(localDraftKey);
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            console.warn('local draft load failed', error);
            return null;
        }
    }

    function clearLocalDraft() {
        try {
            localStorage.removeItem(localDraftKey);
        } catch (error) {
            console.warn('local draft clear failed', error);
        }
    }

    async function loadRemoteState() {
        const client = createClient();
        if (!client) {
            setStatus('未加载 Supabase 客户端。', 'error');
            return;
        }

        const { data, error } = await client
            .from(storageConfig.publishedTable)
            .select('payload, updated_at, published_at')
            .eq('slug', storageConfig.slug)
            .maybeSingle();

        if (error) {
            setStatus('读取发布版失败：' + error.message + '。如果还没建表，请先执行下方 SQL。', 'error');
            return;
        }

        if (!data || !data.payload) {
            setStatus('线上还没有发布内容，当前显示的是页面默认数据。', 'neutral');
            return;
        }

        applyState(data.payload, { skipDraftSave: true });
        setStatus('已读取发布版，发布时间：' + (data.published_at || data.updated_at || '未知'), 'success');
    }

    async function loadDraftState() {
        if (!requireAdmin('读取草稿')) return;

        const client = createClient();
        const { data, error } = await client
            .from(storageConfig.draftTable)
            .select('payload, updated_at')
            .eq('slug', storageConfig.slug)
            .maybeSingle();

        if (error) {
            setStatus('读取草稿失败：' + error.message + '。请先执行最新 SQL 并确认你是管理员。', 'error');
            return;
        }

        if (!data || !data.payload) {
            setStatus('线上还没有保存草稿。', 'neutral');
            return;
        }

        applyState(data.payload, { skipDraftSave: false });
        setStatus('已读取草稿，更新时间：' + (data.updated_at || '未知'), 'success');
    }

    async function saveRemoteState() {
        if (!requireAdmin('保存草稿')) return;

        const client = createClient();
        if (!client) {
            setStatus('未加载 Supabase 客户端。', 'error');
            return;
        }

        const result = readEditors();
        if (result.errors.length) {
            setStatus(result.errors[0], 'error');
            return;
        }

        applyState(result.payload, { skipPopulate: true, skipDraftSave: false });
        setStatus('正在保存草稿到 Supabase...', 'neutral');

        const { error } = await client
            .from(storageConfig.draftTable)
            .upsert([
                {
                    slug: storageConfig.slug,
                    title: storageConfig.title,
                    payload: collectCurrentState(),
                    updated_by: currentUserEmail()
                }
            ], { onConflict: 'slug' });

        if (error) {
            setStatus('保存草稿失败：' + error.message + '。请检查最新 SQL 和管理员权限。', 'error');
            return;
        }

        setStatus('已保存草稿到 Supabase。', 'success');
    }

    async function publishRemoteState() {
        if (!requireAdmin('发布正式版')) return;

        const client = createClient();
        const result = readEditors();
        if (result.errors.length) {
            setStatus(result.errors[0], 'error');
            return;
        }

        applyState(result.payload, { skipPopulate: true, skipDraftSave: false });
        setStatus('正在发布到线上...', 'neutral');

        const { error } = await client
            .from(storageConfig.publishedTable)
            .upsert([
                {
                    slug: storageConfig.slug,
                    title: storageConfig.title,
                    payload: collectCurrentState(),
                    published_by: currentUserEmail(),
                    published_at: new Date().toISOString()
                }
            ], { onConflict: 'slug' });

        if (error) {
            setStatus('发布失败：' + error.message + '。请检查最新 SQL 和管理员权限。', 'error');
            return;
        }

        setStatus('已发布正式版，普通访客现在看到的是最新内容。', 'success');
    }

    function applyEditorsToPage() {
        if (!requireAdmin('应用草稿')) return;
        const result = readEditors();
        if (result.errors.length) {
            setStatus(result.errors[0], 'error');
            return;
        }

        applyState(result.payload, { skipPopulate: true, skipDraftSave: false });
        setStatus('已应用当前编辑内容到页面，并保存到浏览器草稿。', 'success');
    }

    function resetToDefaults() {
        if (!requireAdmin('恢复默认')) return;
        applyState(defaultState, { skipPopulate: false, skipDraftSave: true });
        clearLocalDraft();
        setStatus('已恢复到页面默认数据。', 'success');
    }

    function downloadJson() {
        if (!requireAdmin('下载 JSON')) return;
        const result = readEditors();
        if (result.errors.length) {
            setStatus(result.errors[0], 'error');
            return;
        }

        const blob = new Blob([JSON.stringify(result.payload, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = storageConfig.slug + '.json';
        link.click();
        URL.revokeObjectURL(url);
        setStatus('已导出当前数据 JSON。', 'success');
    }

    async function copySql() {
        const sql = getSqlTemplate();
        try {
            await navigator.clipboard.writeText(sql);
            setStatus('建表 SQL 已复制。', 'success');
        } catch (error) {
            setStatus('复制失败，请手动复制面板底部 SQL。', 'error');
        }
    }

    async function verifyAdminAccess() {
        const client = createClient();
        const email = currentUserEmail();
        if (!email) {
            authState.isAdmin = false;
            return false;
        }

        const { data, error } = await client
            .from(storageConfig.adminTable)
            .select('email, is_active')
            .eq('email', email)
            .maybeSingle();

        if (error) {
            authState.isAdmin = false;
            setStatus('管理员校验失败：' + error.message + '。请先执行最新 SQL。', 'error');
            return false;
        }

        authState.isAdmin = !!(data && data.is_active !== false);
        return authState.isAdmin;
    }

    function updateAuthUi() {
        if (!panelNode || !toggleNode) return;
        const isAdmin = authState.isAdmin;
        toggleNode.textContent = isAdmin ? '编辑看板' : '管理员登录';
        panelNode.querySelectorAll('[data-admin-only]').forEach((node) => {
            node.hidden = !isAdmin;
        });
        panelNode.querySelectorAll('[data-guest-only]').forEach((node) => {
            node.hidden = isAdmin;
        });

        if (visualNodes.authHint) {
            visualNodes.authHint.textContent = isAdmin
                ? ('管理员：' + currentUserEmail() + '，可保存草稿、下载 JSON、发布正式版。')
                : '普通访客只查看已发布内容。管理员登录后可编辑、保存、下载、发布。';
        }

        if (visualNodes.authUserBadge) {
            visualNodes.authUserBadge.textContent = isAdmin ? currentUserEmail() : '未登录';
        }
    }

    async function handleAdminLogin(event) {
        event.preventDefault();
        const client = createClient();
        const email = visualNodes.loginEmail?.value.trim() || '';
        const password = visualNodes.loginPassword?.value || '';

        if (!email || !password) {
            setStatus('请先输入管理员邮箱和密码。', 'error');
            return;
        }

        setStatus('正在登录管理员账号...', 'neutral');
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) {
            setStatus('登录失败：' + error.message, 'error');
            return;
        }

        authState.session = data.session || null;
        authState.user = data.user || data.session?.user || null;
        const isAdmin = await verifyAdminAccess();
        updateAuthUi();

        if (!isAdmin) {
            setStatus('账号已登录，但不在 dashboard_admins 管理员名单中。', 'error');
            return;
        }

        const localDraft = loadLocalDraft();
        if (localDraft) {
            applyState(localDraft, { skipPopulate: false, skipDraftSave: true });
            setStatus('管理员登录成功，已加载浏览器本地草稿。', 'success');
            return;
        }

        await loadDraftState();
    }

    async function handleAdminLogout() {
        const client = createClient();
        await client.auth.signOut();
        authState.session = null;
        authState.user = null;
        authState.isAdmin = false;
        updateAuthUi();
        await loadRemoteState();
        setStatus('已退出管理员登录，当前仅显示发布版内容。', 'success');
    }

    function togglePanel() {
        const isOpen = panelNode.classList.toggle('open');
        toggleNode.classList.toggle('active', isOpen);
    }

    function buildPanel() {
        const style = document.createElement('style');
        style.textContent = [
            '.dashboard-editor-toggle{position:fixed;right:20px;bottom:20px;z-index:9999;border:none;border-radius:999px;background:#17375e;color:#fff;padding:12px 18px;font-size:14px;font-weight:700;box-shadow:0 12px 28px rgba(23,55,94,.28);cursor:pointer;}',
            '.dashboard-editor-toggle.active{background:#245d98;}',
            '.dashboard-editor-panel{position:fixed;top:18px;right:18px;width:min(680px,calc(100vw - 24px));height:calc(100vh - 36px);background:#fff;border:1px solid #dbe5f0;border-radius:20px;box-shadow:0 22px 40px rgba(15,23,42,.18);z-index:9998;display:flex;flex-direction:column;transform:translateX(calc(100% + 24px));transition:transform .25s ease;overflow:hidden;}',
            '.dashboard-editor-panel.open{transform:translateX(0);}',
            '.dashboard-editor-head{padding:18px 20px;border-bottom:1px solid #e2e8f0;background:linear-gradient(135deg,#17375e 0%,#245d98 100%);color:#fff;}',
            '.dashboard-editor-head h3{margin:0 0 6px 0;font-size:18px;}',
            '.dashboard-editor-head p{margin:0;font-size:12px;line-height:1.6;color:rgba(255,255,255,.82);}',
            '.dashboard-editor-status{padding:10px 20px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#425466;background:#f8fbff;}',
            '.dashboard-editor-status[data-tone="success"]{color:#166534;background:#f0fdf4;}',
            '.dashboard-editor-status[data-tone="error"]{color:#991b1b;background:#fef2f2;}',
            '.dashboard-editor-auth{padding:14px 20px;border-bottom:1px solid #e2e8f0;background:#fff;display:flex;flex-direction:column;gap:12px;}',
            '.dashboard-editor-auth-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;}',
            '.dashboard-editor-auth-badge{font-size:12px;color:#64748b;background:#eff6ff;padding:6px 10px;border-radius:999px;}',
            '.dashboard-editor-login-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}',
            '.dashboard-editor-actions{display:flex;flex-wrap:wrap;gap:8px;padding:14px 20px;border-bottom:1px solid #e2e8f0;background:#fff;}',
            '.dashboard-editor-actions button{border:1px solid #c7d4e4;background:#fff;color:#17375e;border-radius:10px;padding:9px 12px;font-size:12px;font-weight:700;cursor:pointer;}',
            '.dashboard-editor-actions button.primary{background:#17375e;color:#fff;border-color:#17375e;}',
            '.dashboard-editor-scroll{padding:0 20px 20px;overflow:auto;display:flex;flex-direction:column;gap:12px;}',
            '.dashboard-editor-block{border:1px solid #dbe5f0;border-radius:14px;overflow:hidden;background:#fff;}',
            '.dashboard-editor-block summary{cursor:pointer;list-style:none;padding:12px 14px;font-size:13px;font-weight:700;color:#17375e;background:#f8fbff;}',
            '.dashboard-editor-block summary::-webkit-details-marker{display:none;}',
            '.dashboard-editor-block textarea{width:100%;min-height:220px;border:none;border-top:1px solid #e2e8f0;padding:14px;font-family:Consolas,Monaco,monospace;font-size:12px;line-height:1.6;resize:vertical;outline:none;}',
            '.dashboard-editor-block.sql textarea{min-height:260px;background:#f8fafc;}',
            '.dashboard-editor-section{padding:14px;border-top:1px solid #e2e8f0;display:flex;flex-direction:column;gap:12px;}',
            '.dashboard-editor-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;}',
            '.dashboard-editor-section-head strong{font-size:13px;color:#17375e;}',
            '.dashboard-editor-section-head span{font-size:11px;color:#64748b;}',
            '.dashboard-editor-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}',
            '.dashboard-editor-field{display:flex;flex-direction:column;gap:6px;font-size:12px;color:#334155;}',
            '.dashboard-editor-field span{font-weight:700;color:#17375e;}',
            '.dashboard-editor-field input,.dashboard-editor-field textarea{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:9px 10px;font-size:12px;line-height:1.5;outline:none;background:#fff;font-family:inherit;}',
            '.dashboard-editor-field textarea{min-height:84px;resize:vertical;}',
            '.dashboard-editor-list{display:flex;flex-direction:column;gap:10px;}',
            '.dashboard-editor-row{display:flex;gap:10px;align-items:flex-start;padding:10px;border:1px solid #dbe5f0;border-radius:12px;background:#fbfdff;}',
            '.dashboard-editor-row-fields{flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}',
            '.dashboard-editor-mini{border:1px solid #c7d4e4;background:#fff;color:#17375e;border-radius:10px;padding:7px 10px;font-size:12px;font-weight:700;cursor:pointer;align-self:flex-start;}',
            '.dashboard-editor-mini.danger{color:#b42318;border-color:#f1b5b0;}',
            '.dashboard-editor-empty{padding:12px;border:1px dashed #cbd5e1;border-radius:12px;font-size:12px;color:#64748b;background:#f8fafc;}',
            '.dashboard-editor-tip{font-size:11px;color:#64748b;line-height:1.6;}',
            '.dashboard-editor-advanced-note{padding:0 14px 14px;font-size:11px;color:#64748b;line-height:1.6;}',
            '.dashboard-editor-block.visual summary{background:linear-gradient(180deg,#f8fbff 0%,#eef5ff 100%);}',
            '.dashboard-editor-block.visual .dashboard-editor-section + .dashboard-editor-section{border-top:1px solid #e2e8f0;}',
            '.dashboard-editor-panel [hidden]{display:none !important;}',
            '@media (max-width: 520px){.dashboard-editor-grid,.dashboard-editor-row-fields{grid-template-columns:1fr;}.dashboard-editor-row{flex-direction:column;}.dashboard-editor-row .dashboard-editor-mini{align-self:stretch;}}',
            '@media (max-width: 768px){.dashboard-editor-panel{top:0;right:0;width:100vw;height:100vh;border-radius:0}.dashboard-editor-toggle{right:14px;bottom:14px}.dashboard-editor-login-grid,.dashboard-editor-grid,.dashboard-editor-row-fields{grid-template-columns:1fr}}'
        ].join('');
        document.head.appendChild(style);

        toggleNode = document.createElement('button');
        toggleNode.className = 'dashboard-editor-toggle';
        toggleNode.textContent = '管理员登录';
        toggleNode.addEventListener('click', togglePanel);

        panelNode = document.createElement('aside');
        panelNode.className = 'dashboard-editor-panel';
        panelNode.innerHTML = [
            '<div class="dashboard-editor-head">',
            '  <h3>看板数据编辑器</h3>',
            '  <p>普通访客只查看已发布版本。管理员登录后可编辑、保存草稿、下载 JSON、发布正式版。</p>',
            '</div>',
            '<div class="dashboard-editor-status" data-tone="neutral">正在初始化编辑器...</div>',
            '<div class="dashboard-editor-auth">',
            '  <div class="dashboard-editor-auth-bar">',
            '    <strong data-auth-hint>普通访客只查看已发布内容。管理员登录后可编辑、保存、下载、发布。</strong>',
            '    <span class="dashboard-editor-auth-badge" data-auth-user>未登录</span>',
            '  </div>',
            '  <form class="dashboard-editor-login-grid" data-guest-only>',
            '    <label class="dashboard-editor-field"><span>管理员邮箱</span><input type="email" data-auth-email placeholder="admin@example.com"></label>',
            '    <label class="dashboard-editor-field"><span>密码</span><input type="password" data-auth-password placeholder="输入 Supabase Auth 密码"></label>',
            '    <div style="grid-column:1 / -1;display:flex;gap:8px;flex-wrap:wrap;">',
            '      <button type="submit" class="dashboard-editor-mini">登录管理员</button>',
            '      <span class="dashboard-editor-tip">请先在 Supabase Auth 创建账号，并把邮箱加入 dashboard_admins 表。</span>',
            '    </div>',
            '  </form>',
            '  <div data-admin-only hidden style="display:flex;gap:8px;flex-wrap:wrap;">',
            '    <button type="button" class="dashboard-editor-mini" data-action="logout">退出登录</button>',
            '    <span class="dashboard-editor-tip">当前为管理员模式，可维护草稿和正式版。</span>',
            '  </div>',
            '</div>',
            '<div class="dashboard-editor-actions" data-admin-only hidden>',
            '  <button type="button" class="primary" data-action="apply">应用到页面</button>',
            '  <button type="button" class="primary" data-action="save-remote">保存草稿</button>',
            '  <button type="button" class="primary" data-action="publish-remote">发布正式版</button>',
            '  <button type="button" data-action="load-draft">读取草稿</button>',
            '  <button type="button" data-action="load-remote">读取发布版</button>',
            '  <button type="button" data-action="refresh-form">刷新表单</button>',
            '  <button type="button" data-action="download">下载 JSON</button>',
            '  <button type="button" data-action="copy-sql">复制建表 SQL</button>',
            '  <button type="button" data-action="reset">恢复默认</button>',
            '</div>',
            '<div class="dashboard-editor-scroll" data-admin-only hidden></div>'
        ].join('');

        document.body.appendChild(panelNode);
        document.body.appendChild(toggleNode);

        statusNode = panelNode.querySelector('.dashboard-editor-status');
        visualNodes.authHint = panelNode.querySelector('[data-auth-hint]');
        visualNodes.authUserBadge = panelNode.querySelector('[data-auth-user]');
        visualNodes.loginEmail = panelNode.querySelector('[data-auth-email]');
        visualNodes.loginPassword = panelNode.querySelector('[data-auth-password]');
        const scrollNode = panelNode.querySelector('.dashboard-editor-scroll');

        const visualBlock = document.createElement('details');
        visualBlock.className = 'dashboard-editor-block visual';
        visualBlock.open = true;
        visualBlock.innerHTML = [
            '<summary>可视化表单编辑</summary>',
            '<div class="dashboard-editor-section" data-visual-section="overview">',
            '  <div class="dashboard-editor-section-head"><div><strong>服务总览</strong><span>修改页头核心指标与统计口径</span></div></div>',
            '  <div class="dashboard-editor-grid">',
            '    <label class="dashboard-editor-field"><span>总进线量</span><input type="number" min="0" step="1" data-field="overview-total"></label>',
            '    <label class="dashboard-editor-field"><span>咨询量</span><input type="number" min="0" step="1" data-field="overview-consult"></label>',
            '    <label class="dashboard-editor-field"><span>投诉量</span><input type="number" min="0" step="1" data-field="overview-complaint"></label>',
            '    <label class="dashboard-editor-field"><span>统计周期</span><input type="text" data-field="overview-period" placeholder="2026/02/01 - 2026/02/28"></label>',
            '    <label class="dashboard-editor-field" style="grid-column:1 / -1;"><span>数据来源说明</span><input type="text" data-field="overview-source" placeholder="业务明细汇总"></label>',
            '  </div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="channels">',
            '  <div class="dashboard-editor-section-head"><div><strong>渠道分布</strong><span>管理电话、在线客服等渠道卡片</span></div><button type="button" class="dashboard-editor-mini" data-action="add-channel">新增渠道</button></div>',
            '  <div class="dashboard-editor-list" data-list="channels"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="progress">',
            '  <div class="dashboard-editor-section-head"><div><strong>投诉进度</strong><span>编辑区域总量、未结案与结案率</span></div><button type="button" class="dashboard-editor-mini" data-action="add-progress">新增区域</button></div>',
            '  <div class="dashboard-editor-list" data-list="progress"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="business-meta">',
            '  <div class="dashboard-editor-section-head"><div><strong>业务分析总览</strong><span>编辑业务总量与排除项</span></div></div>',
            '  <div class="dashboard-editor-grid">',
            '    <label class="dashboard-editor-field"><span>业务总量</span><input type="number" min="0" step="1" data-field="business-total"></label>',
            '    <label class="dashboard-editor-field"><span>排除项数量</span><input type="number" min="0" step="1" data-field="business-excluded-count"></label>',
            '    <label class="dashboard-editor-field" style="grid-column:1 / -1;"><span>排除项名称</span><input type="text" data-field="business-excluded-label" placeholder="无效咨询"></label>',
            '  </div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="business-tabs">',
            '  <div class="dashboard-editor-section-head"><div><strong>业务分析 Tabs</strong><span>编辑 tabs 的标题、说明和 panels</span></div><button type="button" class="dashboard-editor-mini" data-action="add-business-tab">新增 Tab</button></div>',
            '  <div class="dashboard-editor-list" data-list="business-tabs"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="business-cards">',
            '  <div class="dashboard-editor-section-head"><div><strong>业务分析 Cards</strong><span>按 tabId 归属到对应页签</span></div><button type="button" class="dashboard-editor-mini" data-action="add-business-card">新增 Card</button></div>',
            '  <div class="dashboard-editor-list" data-list="business-cards"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="complaint-summary">',
            '  <div class="dashboard-editor-section-head"><div><strong>投诉区域 Summary</strong><span>编辑区域标题、说明和 summary 指标</span></div><button type="button" class="dashboard-editor-mini" data-action="add-complaint-summary">新增区域</button></div>',
            '  <div class="dashboard-editor-list" data-list="complaint-summary"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="dealer-region">',
            '  <div class="dashboard-editor-section-head"><div><strong>经销商分布</strong><span>编辑区域文案和总量指标</span></div><button type="button" class="dashboard-editor-mini" data-action="add-dealer-region">新增区域</button></div>',
            '  <div class="dashboard-editor-list" data-list="dealer-region"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="voc">',
            '  <div class="dashboard-editor-section-head"><div><strong>VOC 词云</strong><span>编辑高频问题词条与频次</span></div><button type="button" class="dashboard-editor-mini" data-action="add-voc">新增词条</button></div>',
            '  <div class="dashboard-editor-list" data-list="voc"></div>',
            '</div>',
            '<div class="dashboard-editor-section" data-visual-section="appendix-summary">',
            '  <div class="dashboard-editor-section-head"><div><strong>附录明细</strong><span>编辑经销商级附录摘要，门店明细仍在 JSON 中维护</span></div><button type="button" class="dashboard-editor-mini" data-action="add-appendix-summary">新增附录行</button></div>',
            '  <div class="dashboard-editor-list" data-list="appendix-summary"></div>',
            '</div>',
            '<div class="dashboard-editor-advanced-note">表单修改会自动同步到下方对应 JSON。业务分析 tabs/cards、投诉 tables、经销商 stores 等复杂明细仍可在 JSON 高级区继续维护。</div>'
        ].join('');
        scrollNode.appendChild(visualBlock);

        visualNodes.formRoot = visualBlock;
        visualNodes.overviewTotal = visualBlock.querySelector('[data-field="overview-total"]');
        visualNodes.overviewConsult = visualBlock.querySelector('[data-field="overview-consult"]');
        visualNodes.overviewComplaint = visualBlock.querySelector('[data-field="overview-complaint"]');
        visualNodes.overviewPeriod = visualBlock.querySelector('[data-field="overview-period"]');
        visualNodes.overviewSource = visualBlock.querySelector('[data-field="overview-source"]');
        visualNodes.businessTotal = visualBlock.querySelector('[data-field="business-total"]');
        visualNodes.businessExcludedLabel = visualBlock.querySelector('[data-field="business-excluded-label"]');
        visualNodes.businessExcludedCount = visualBlock.querySelector('[data-field="business-excluded-count"]');
        visualNodes.channelsContainer = visualBlock.querySelector('[data-list="channels"]');
        visualNodes.progressContainer = visualBlock.querySelector('[data-list="progress"]');
        visualNodes.businessTabsContainer = visualBlock.querySelector('[data-list="business-tabs"]');
        visualNodes.businessCardsContainer = visualBlock.querySelector('[data-list="business-cards"]');
        visualNodes.complaintSummaryContainer = visualBlock.querySelector('[data-list="complaint-summary"]');
        visualNodes.dealerRegionContainer = visualBlock.querySelector('[data-list="dealer-region"]');
        visualNodes.vocContainer = visualBlock.querySelector('[data-list="voc"]');
        visualNodes.appendixSummaryContainer = visualBlock.querySelector('[data-list="appendix-summary"]');

        visualBlock.addEventListener('input', handleVisualInput);
        visualBlock.addEventListener('click', handleVisualClick);

        datasetOrder.forEach(([key, label], index) => {
            const wrapper = document.createElement('details');
            wrapper.className = 'dashboard-editor-block';
            if (index === 0) wrapper.open = false;

            const summary = document.createElement('summary');
            summary.textContent = label + ' · ' + key;
            const textarea = document.createElement('textarea');
            textarea.dataset.key = key;
            textarea.spellcheck = false;
            if (key === 'serviceOverviewData' || key === 'progressData' || key === 'vocWordCloudData' || key === 'businessAnalysisData' || key === 'complaintRegionPageData' || key === 'dealerIssueDistributionData' || key === 'dealerIssuePageMeta' || key === 'appendixData') {
                textarea.addEventListener('input', function () {
                    refreshFormsFromJson({ silent: true });
                });
            }

            wrapper.appendChild(summary);
            wrapper.appendChild(textarea);
            scrollNode.appendChild(wrapper);
            editorNodes[key] = textarea;
        });

        const sqlBlock = document.createElement('details');
        sqlBlock.className = 'dashboard-editor-block sql';
        sqlBlock.innerHTML = '<summary>Supabase 建表 SQL</summary><textarea readonly></textarea>';
        sqlBlock.querySelector('textarea').value = getSqlTemplate();
        scrollNode.appendChild(sqlBlock);

        panelNode.querySelector('[data-guest-only]').addEventListener('submit', handleAdminLogin);
        panelNode.querySelector('[data-action="logout"]').addEventListener('click', handleAdminLogout);
        panelNode.querySelector('[data-action="apply"]').addEventListener('click', applyEditorsToPage);
        panelNode.querySelector('[data-action="save-remote"]').addEventListener('click', saveRemoteState);
        panelNode.querySelector('[data-action="publish-remote"]').addEventListener('click', publishRemoteState);
        panelNode.querySelector('[data-action="load-remote"]').addEventListener('click', loadRemoteState);
        panelNode.querySelector('[data-action="load-draft"]').addEventListener('click', loadDraftState);
        panelNode.querySelector('[data-action="refresh-form"]').addEventListener('click', function () {
            refreshFormsFromJson();
        });
        panelNode.querySelector('[data-action="download"]').addEventListener('click', downloadJson);
        panelNode.querySelector('[data-action="copy-sql"]').addEventListener('click', copySql);
        panelNode.querySelector('[data-action="reset"]').addEventListener('click', resetToDefaults);
        updateAuthUi();
    }

    async function initialize() {
        buildPanel();
        defaultState = collectCurrentState();
        populateEditorsFromState();
        createClient();
        const client = createClient();
        const sessionResult = await client.auth.getSession();
        authState.session = sessionResult.data.session || null;
        authState.user = sessionResult.data.session?.user || null;
        if (authState.user) {
            await verifyAdminAccess();
        }
        client.auth.onAuthStateChange(async function (_event, session) {
            authState.session = session || null;
            authState.user = session?.user || null;
            if (authState.user) {
                await verifyAdminAccess();
            } else {
                authState.isAdmin = false;
            }
            updateAuthUi();
        });

        setStatus('正在读取已发布内容...', 'neutral');
        await loadRemoteState();

        if (authState.isAdmin) {
            const localDraft = loadLocalDraft();
            if (localDraft) {
                applyState(localDraft, { skipPopulate: false, skipDraftSave: true });
                setStatus('管理员模式：已加载浏览器本地草稿。你也可以点击“读取草稿”拉取 Supabase 草稿。', 'success');
            } else {
                await loadDraftState();
            }
        } else if (statusNode && statusNode.dataset.tone === 'neutral') {
            setStatus('普通访客模式：当前展示的是已发布版本。', 'neutral');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})();
