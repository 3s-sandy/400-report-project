(function () {
    const builtInFallbackConfig = {
        projectUrl: 'https://votcwhpxnnfzuakojvun.supabase.co',
        publishableKey: 'sb_publishable_CCb--UZBVKkQw5u3lUFpCg_0Bk1kU0X',
        table: 'dashboard_documents',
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
        ['appendixData', '附录明细']
    ];

    let supabaseClient = null;
    let statusNode = null;
    let panelNode = null;
    let toggleNode = null;
    let editorNodes = {};
    let visualNodes = {};
    let defaultState = null;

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
            appendixData: deepClone(window.appendixData || {})
        };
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
            "create table if not exists public.dashboard_documents (",
            "  slug text primary key,",
            "  title text not null,",
            "  payload jsonb not null default '{}'::jsonb,",
            "  created_at timestamptz not null default timezone('utc', now()),",
            "  updated_at timestamptz not null default timezone('utc', now())",
            ");",
            "",
            "create or replace function public.set_dashboard_documents_updated_at()",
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
            "execute function public.set_dashboard_documents_updated_at();",
            "",
            "alter table public.dashboard_documents enable row level security;",
            "",
            "drop policy if exists dashboard_documents_select_all on public.dashboard_documents;",
            "create policy dashboard_documents_select_all",
            "on public.dashboard_documents",
            "for select",
            "to anon, authenticated",
            "using (true);",
            "",
            "drop policy if exists dashboard_documents_insert_all on public.dashboard_documents;",
            "create policy dashboard_documents_insert_all",
            "on public.dashboard_documents",
            "for insert",
            "to anon, authenticated",
            "with check (true);",
            "",
            "drop policy if exists dashboard_documents_update_all on public.dashboard_documents;",
            "create policy dashboard_documents_update_all",
            "on public.dashboard_documents",
            "for update",
            "to anon, authenticated",
            "using (true)",
            "with check (true);"
        ].join('\n');
    }

    function setStatus(message, tone) {
        if (!statusNode) return;
        statusNode.textContent = message;
        statusNode.dataset.tone = tone || 'neutral';
    }

    function createClient() {
        if (supabaseClient || !window.supabase) return supabaseClient;
        supabaseClient = window.supabase.createClient(storageConfig.projectUrl, storageConfig.publishableKey, {
            auth: {
                persistSession: false,
                autoRefreshToken: false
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

    function populateVisualEditorsFromState(snapshot) {
        if (!visualNodes.formRoot) return;

        const overview = snapshot.serviceOverviewData || {};
        visualNodes.overviewTotal.value = overview.total ?? 0;
        visualNodes.overviewConsult.value = overview.consult ?? 0;
        visualNodes.overviewComplaint.value = overview.complaint ?? 0;
        visualNodes.overviewPeriod.value = overview.periodLabel || '';
        visualNodes.overviewSource.value = overview.sourceLabel || '';

        renderCollectionRows(visualNodes.channelsContainer, overview.channels || [], createChannelRow);
        renderCollectionRows(visualNodes.progressContainer, snapshot.progressData || [], createProgressRow);
        renderCollectionRows(visualNodes.vocContainer, snapshot.vocWordCloudData || [], createVocRow);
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
        } else if (section === 'voc') {
            syncVocTextareaFromForm();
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

        if (action === 'remove-row') {
            const row = button.closest('.dashboard-editor-row');
            const section = button.closest('[data-visual-section]')?.dataset.visualSection;
            if (row) row.remove();
            if (section === 'channels') {
                syncOverviewTextareaFromForm();
            } else if (section === 'progress') {
                syncProgressTextareaFromForm();
            } else if (section === 'voc') {
                syncVocTextareaFromForm();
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
            .from(storageConfig.table)
            .select('payload, updated_at')
            .eq('slug', storageConfig.slug)
            .maybeSingle();

        if (error) {
            setStatus('读取失败：' + error.message + '。如果还没建表，请先执行下方 SQL。', 'error');
            return;
        }

        if (!data || !data.payload) {
            setStatus('线上还没有保存内容，当前显示的是页面默认数据。', 'neutral');
            return;
        }

        applyState(data.payload, { skipDraftSave: false });
        setStatus('已读取线上数据，更新时间：' + (data.updated_at || '未知'), 'success');
    }

    async function saveRemoteState() {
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
        setStatus('正在保存到 Supabase...', 'neutral');

        const { error } = await client
            .from(storageConfig.table)
            .upsert([
                {
                    slug: storageConfig.slug,
                    title: storageConfig.title,
                    payload: collectCurrentState()
                }
            ], { onConflict: 'slug' });

        if (error) {
            setStatus('保存失败：' + error.message + '。请检查表结构和 RLS。', 'error');
            return;
        }

        setStatus('已保存到 Supabase。', 'success');
    }

    function applyEditorsToPage() {
        const result = readEditors();
        if (result.errors.length) {
            setStatus(result.errors[0], 'error');
            return;
        }

        applyState(result.payload, { skipPopulate: true, skipDraftSave: false });
        setStatus('已应用当前编辑内容到页面，并保存到浏览器草稿。', 'success');
    }

    function resetToDefaults() {
        applyState(defaultState, { skipPopulate: false, skipDraftSave: true });
        clearLocalDraft();
        setStatus('已恢复到页面默认数据。', 'success');
    }

    function downloadJson() {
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

    function togglePanel() {
        const isOpen = panelNode.classList.toggle('open');
        toggleNode.classList.toggle('active', isOpen);
    }

    function buildPanel() {
        const style = document.createElement('style');
        style.textContent = [
            '.dashboard-editor-toggle{position:fixed;right:20px;bottom:20px;z-index:9999;border:none;border-radius:999px;background:#17375e;color:#fff;padding:12px 18px;font-size:14px;font-weight:700;box-shadow:0 12px 28px rgba(23,55,94,.28);cursor:pointer;}',
            '.dashboard-editor-toggle.active{background:#245d98;}',
            '.dashboard-editor-panel{position:fixed;top:18px;right:18px;width:min(520px,calc(100vw - 24px));height:calc(100vh - 36px);background:#fff;border:1px solid #dbe5f0;border-radius:20px;box-shadow:0 22px 40px rgba(15,23,42,.18);z-index:9998;display:flex;flex-direction:column;transform:translateX(calc(100% + 24px));transition:transform .25s ease;overflow:hidden;}',
            '.dashboard-editor-panel.open{transform:translateX(0);}',
            '.dashboard-editor-head{padding:18px 20px;border-bottom:1px solid #e2e8f0;background:linear-gradient(135deg,#17375e 0%,#245d98 100%);color:#fff;}',
            '.dashboard-editor-head h3{margin:0 0 6px 0;font-size:18px;}',
            '.dashboard-editor-head p{margin:0;font-size:12px;line-height:1.6;color:rgba(255,255,255,.82);}',
            '.dashboard-editor-status{padding:10px 20px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#425466;background:#f8fbff;}',
            '.dashboard-editor-status[data-tone="success"]{color:#166534;background:#f0fdf4;}',
            '.dashboard-editor-status[data-tone="error"]{color:#991b1b;background:#fef2f2;}',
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
            '@media (max-width: 520px){.dashboard-editor-grid,.dashboard-editor-row-fields{grid-template-columns:1fr;}.dashboard-editor-row{flex-direction:column;}.dashboard-editor-row .dashboard-editor-mini{align-self:stretch;}}',
            '@media (max-width: 768px){.dashboard-editor-panel{top:0;right:0;width:100vw;height:100vh;border-radius:0}.dashboard-editor-toggle{right:14px;bottom:14px}}'
        ].join('');
        document.head.appendChild(style);

        toggleNode = document.createElement('button');
        toggleNode.className = 'dashboard-editor-toggle';
        toggleNode.textContent = '编辑看板';
        toggleNode.addEventListener('click', togglePanel);

        panelNode = document.createElement('aside');
        panelNode.className = 'dashboard-editor-panel';
        panelNode.innerHTML = [
            '<div class="dashboard-editor-head">',
            '  <h3>看板数据编辑器</h3>',
            '  <p>支持三种模式：本地浏览器草稿、页面即时应用、Supabase 远程保存。</p>',
            '</div>',
            '<div class="dashboard-editor-status" data-tone="neutral">正在初始化编辑器...</div>',
            '<div class="dashboard-editor-actions">',
            '  <button type="button" class="primary" data-action="apply">应用到页面</button>',
            '  <button type="button" class="primary" data-action="save-remote">保存到 Supabase</button>',
            '  <button type="button" data-action="load-remote">读取线上</button>',
            '  <button type="button" data-action="refresh-form">刷新表单</button>',
            '  <button type="button" data-action="download">下载 JSON</button>',
            '  <button type="button" data-action="copy-sql">复制建表 SQL</button>',
            '  <button type="button" data-action="reset">恢复默认</button>',
            '</div>',
            '<div class="dashboard-editor-scroll"></div>'
        ].join('');

        document.body.appendChild(panelNode);
        document.body.appendChild(toggleNode);

        statusNode = panelNode.querySelector('.dashboard-editor-status');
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
            '<div class="dashboard-editor-section" data-visual-section="voc">',
            '  <div class="dashboard-editor-section-head"><div><strong>VOC 词云</strong><span>编辑高频问题词条与频次</span></div><button type="button" class="dashboard-editor-mini" data-action="add-voc">新增词条</button></div>',
            '  <div class="dashboard-editor-list" data-list="voc"></div>',
            '</div>',
            '<div class="dashboard-editor-advanced-note">表单修改会自动同步到下方对应 JSON。业务分析、经销商明细、附录等复杂数据仍可在 JSON 高级区继续维护。</div>'
        ].join('');
        scrollNode.appendChild(visualBlock);

        visualNodes.formRoot = visualBlock;
        visualNodes.overviewTotal = visualBlock.querySelector('[data-field="overview-total"]');
        visualNodes.overviewConsult = visualBlock.querySelector('[data-field="overview-consult"]');
        visualNodes.overviewComplaint = visualBlock.querySelector('[data-field="overview-complaint"]');
        visualNodes.overviewPeriod = visualBlock.querySelector('[data-field="overview-period"]');
        visualNodes.overviewSource = visualBlock.querySelector('[data-field="overview-source"]');
        visualNodes.channelsContainer = visualBlock.querySelector('[data-list="channels"]');
        visualNodes.progressContainer = visualBlock.querySelector('[data-list="progress"]');
        visualNodes.vocContainer = visualBlock.querySelector('[data-list="voc"]');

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
            if (key === 'serviceOverviewData' || key === 'progressData' || key === 'vocWordCloudData') {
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

        panelNode.querySelector('[data-action="apply"]').addEventListener('click', applyEditorsToPage);
        panelNode.querySelector('[data-action="save-remote"]').addEventListener('click', saveRemoteState);
        panelNode.querySelector('[data-action="load-remote"]').addEventListener('click', loadRemoteState);
        panelNode.querySelector('[data-action="refresh-form"]').addEventListener('click', function () {
            refreshFormsFromJson();
        });
        panelNode.querySelector('[data-action="download"]').addEventListener('click', downloadJson);
        panelNode.querySelector('[data-action="copy-sql"]').addEventListener('click', copySql);
        panelNode.querySelector('[data-action="reset"]').addEventListener('click', resetToDefaults);
    }

    async function initialize() {
        buildPanel();
        defaultState = collectCurrentState();
        populateEditorsFromState();
        createClient();

        const localDraft = loadLocalDraft();
        if (localDraft) {
            applyState(localDraft, { skipPopulate: false, skipDraftSave: true });
            setStatus('已加载浏览器本地草稿。你也可以点击“读取线上”拉取 Supabase 数据。', 'success');
            return;
        }

        setStatus('正在尝试读取 Supabase 数据...', 'neutral');
        await loadRemoteState();
        if (statusNode && statusNode.dataset.tone === 'neutral') {
            setStatus('编辑器已就绪。先改 JSON，再点“应用到页面”或“保存到 Supabase”。', 'neutral');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})();
