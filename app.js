(() => {
  'use strict';
  const config = window.IDEA_SITE_CONFIG || {};
  const API_URL = String(config.API_URL || '').trim();
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { token: sessionStorage.getItem('erpToken') || '', user: JSON.parse(sessionStorage.getItem('erpUser') || '{}'), page: 'dashboard', projects: [], report: { workforce: [], materials: [], cashFlow: [], reportId: '', remarks: '' }, reportTab: 'workforce', caches: {}, selectedProject: '', date: todayIndia(), tasksProject: '', toastTimer: 0 };
  const loginView = $('#loginView'), appView = $('#appView'), content = $('#content'), modal = $('#modal');

  function todayIndia() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  function dateDmy(iso) { const [y,m,d] = String(iso || '').split('-'); return y && m && d ? `${d}/${m}/${y}` : ''; }
  function dateIso(dmy) { const m = String(dmy || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; }
  function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
  function money(value) { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value) || 0); }
  function number(value) { const n = Number(value); return Number.isFinite(n) ? n : 0; }
  function toast(message) { const node = $('#toast'); node.textContent = message; node.classList.add('show'); clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => node.classList.remove('show'), 2800); }
  function busy(message = 'Loading') { content.innerHTML = `<div class="loading"><i class="spinner"></i>${escapeHtml(message)}…</div>`; }
  function sessionValid() {
    if (!state.token || !state.user?.role) return false;
    try { const raw = state.token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'); const payload = JSON.parse(atob(raw)); return Number(payload.expires) > Date.now(); }
    catch (_) { return false; }
  }
  function saveSession(result) {
    state.token = result.token; state.user = result.user || {};
    sessionStorage.setItem('erpToken', state.token); sessionStorage.setItem('erpUser', JSON.stringify(state.user));
  }
  function clearSession() { state.token = ''; state.user = {}; state.caches = {}; sessionStorage.removeItem('erpToken'); sessionStorage.removeItem('erpUser'); }
  function paramsUrl(action, params = {}) {
    const query = new URLSearchParams({ action, token: state.token });
    Object.entries(params).forEach(([k,v]) => { if (v !== undefined && v !== null && v !== '') query.set(k, String(v)); });
    return `${API_URL}?${query}`;
  }
  async function readResponse(response) {
    const text = await response.text();
    if (!response.ok) throw new Error(`Server error: ${response.status}`);
    try { return JSON.parse(text); } catch (_) { throw new Error(text.trimStart().startsWith('<') ? 'The ERP service returned an HTML page. Check the Apps Script deployment.' : 'Unexpected response from the ERP service.'); }
  }
  async function get(action, params = {}) {
    if (!API_URL) throw new Error('The Apps Script endpoint is not configured in site-config.js.');
    const response = await fetch(paramsUrl(action, params), { method: 'GET', redirect: 'follow', cache: 'no-store' });
    const json = await readResponse(response);
    if (json.success === false && /unauthorized|session/i.test(json.message || '')) expireSession();
    return json;
  }
  async function post(payload) {
    if (!API_URL) throw new Error('The Apps Script endpoint is not configured in site-config.js.');
    const response = await fetch(API_URL, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ ...payload, token: state.token }) });
    const json = await readResponse(response);
    if (json.success === false && /unauthorized|session/i.test(json.message || '')) expireSession();
    return json;
  }
  function expireSession() { clearSession(); showLogin('Your session expired. Sign in again.'); }
  function showLogin(message = '') {
    loginView.hidden = false; appView.hidden = true; $('#loginMessage').textContent = message;
    const remembered = localStorage.getItem('erpLoginId') || '';
    if (remembered && !$('#username').value) { $('#username').value = remembered; $('#rememberLogin').checked = true; }
  }
  function showApplication() {
    loginView.hidden = true; appView.hidden = false;
    $('#userBadge').textContent = `${state.user.displayName || state.user.username || 'User'} · ${state.user.role || ''}`;
    $('#navUsername').textContent = state.user.displayName || state.user.username || 'User';
    $('#navRole').textContent = state.user.role || '';
    $('#adminNavGroup').hidden = state.user.role !== 'Admin';
    goto('dashboard');
  }
  function logout() { clearSession(); showLogin(''); $('#password').value = ''; closeNav(); }
  function closeNav() { $('#sideNav').classList.remove('open'); $('#navScrim').classList.remove('visible'); }
  function navActive(page) { $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.page === page)); closeNav(); }
  async function goto(page, options = {}) {
    if (!sessionValid()) { expireSession(); return; }
    state.page = page; navActive(page); content.focus();
    try {
      if (page === 'dashboard') return await renderDashboard();
      if (page === 'report') return await renderReport(options);
      if (page === 'tasks') return await renderTasks(options);
      if (['parties','workforce','materials'].includes(page)) return await renderLibrary(page);
      if (page === 'summaries') return await renderSummaries(options);
      if (page === 'management') return await renderManagement();
      if (page === 'area') return renderAreaStatement();
      content.innerHTML = '<div class="empty-state">Page not found.</div>';
    } catch (error) { content.innerHTML = `<div class="error-panel">${escapeHtml(error.message || 'Unable to load this page.')}</div>`; }
  }
  async function loadProjects() {
    const result = await get('projects');
    if (!result.success) throw new Error(result.message || 'Unable to load projects');
    state.projects = result.projects || [];
    return state.projects;
  }
  function pageHeader(title, description, actions = '') { return `<header class="page-head"><div><p class="eyebrow">IDEA ERP LITE</p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div><div class="page-actions">${actions}</div></header>`; }

  async function renderDashboard() {
    busy('Loading project dashboard');
    const projectResult = await get('androidSummaryProjects');
    if (!projectResult.success) throw new Error(projectResult.message || 'Unable to load projects');
    state.projects = projectResult.projects || [];
    const today = dateDmy(todayIndia());
    const overview = await Promise.all(state.projects.map(async project => {
      const [summary, report] = await Promise.all([
        get('androidProjectSummary', { projectId: project.id }).catch(() => ({ success:false })),
        get('dailyReport', { project: project.name, date: today }).catch(() => ({ success:false }))
      ]);
      const months = Object.values(summary.months || {});
      const materialTotal = months.reduce((sum, month) => sum + (month.materials || []).reduce((a,m) => a + number(m.total), 0), 0);
      const workforceTotal = months.reduce((sum, month) => sum + number(month.workforceBillAmount), 0);
      const workforce = report.workforce || [], materials = report.materials || [];
      const todayWorkers = workforce.reduce((sum,row) => sum + number(row.count), 0);
      const todayExpense = workforce.reduce((sum,row) => sum + number(row.count)*number(row.rate), 0) + materials.reduce((sum,row) => sum + number(row.quantity)*number(row.cost), 0);
      return { ...project, summary, report, materialTotal, workforceTotal, todayWorkers, todayExpense };
    }));
    const active = overview.filter(p => /active|ongoing/i.test(p.summary.project?.status || '')).length;
    const workerCount = overview.reduce((sum,p) => sum + p.todayWorkers, 0);
    const expense = overview.reduce((sum,p) => sum + p.todayExpense, 0);
    const hour = Number(new Intl.DateTimeFormat('en-IN', { timeZone:'Asia/Kolkata', hour:'2-digit', hourCycle:'h23' }).format(new Date()));
    const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const displayName = state.user.displayName || state.user.username || 'there';
    content.innerHTML = `${pageHeader('Today’s Summary', `Project activity · ${today}`, `<button class="button outline" data-action="refresh-dashboard">↻ Refresh</button><button class="button primary" data-action="new-report">＋ New report</button>`)}
      <section class="welcome-banner"><div><span class="welcome-kicker">YOUR SITE OPERATIONS</span><h2>${greeting}, ${escapeHtml(displayName.split(' ')[0])}</h2><p>Here’s the latest activity across your assigned projects.</p></div><div class="welcome-art" aria-hidden="true"><span></span><i></i><b></b></div></section>
      <section class="grid metrics"><article class="metric metric-projects"><span>ACTIVE PROJECTS</span><strong>${active}</strong><small>Across your portfolio</small></article><article class="metric metric-workforce"><span>WORKFORCE TODAY</span><strong>${workerCount.toLocaleString('en-IN')}</strong><small>People on site</small></article><article class="metric metric-expense"><span>EXPENSE TODAY</span><strong>${money(expense)}</strong><small>Workforce + materials</small></article></section>
      <section class="card"><div class="card-head"><h2>Projects</h2><span class="tag">${overview.length} total</span></div>${overview.length ? `<div class="project-grid">${overview.map(project => `<article class="project-card" data-action="open-summary" data-project="${escapeHtml(project.id)}"><h3>${escapeHtml(project.name)}</h3><p>${escapeHtml(project.summary.project?.client || 'Client not specified')} · ${escapeHtml(project.summary.project?.location || 'Location not specified')}</p><div class="project-stats"><span>STATUS<b>${escapeHtml(project.summary.project?.status || '—')}</b></span><span>WORKFORCE<b>${money(project.workforceTotal)}</b></span><span>MATERIALS<b>${money(project.materialTotal)}</b></span></div><div class="progress"><i style="width:${Math.min(100, Math.max(0, number(project.summary.project?.progress)))}%"></i></div><div class="row-actions"><button class="button small outline" data-action="open-report" data-project="${escapeHtml(project.id)}">Daily report</button><button class="button small outline" data-action="open-tasks" data-project="${escapeHtml(project.id)}">Tasks</button></div></article>`).join('')}</div>` : `<div class="empty-state"><b>No projects available</b>There are no projects assigned to this account.</div>`}</section>`;
  }

  async function renderReport(options = {}) {
    busy('Loading daily report');
    const projects = state.projects.length ? state.projects : await loadProjects();
    if (options.projectId) state.selectedProject = options.projectId;
    if (!projects.some(p => p.name === state.selectedProject)) state.selectedProject = projects[0]?.name || '';
    if (options.date) state.date = options.date;
    if (!options.keepData) {
      state.report = { workforce: [], materials: [], cashFlow: [], reportId: '', remarks: '' };
      if (state.selectedProject) {
        const result = await get('dailyReport', { project: state.selectedProject, date: dateDmy(state.date) });
        if (!result.success) throw new Error(result.message || 'Unable to load the report');
        if (result.found) state.report = { workforce:result.workforce||[], materials:result.materials||[], cashFlow:result.cashFlow||[], reportId:result.reportId||'', remarks:result.remarks||'' };
      }
    }
    content.innerHTML = `${pageHeader(state.report.reportId ? 'Edit Daily Report' : 'Daily Report', 'Record workforce, materials, cash flow, and site remarks.', `<button class="button outline" data-action="clear-report">Clear draft</button><button class="button primary" data-action="save-report">${state.report.reportId ? 'Update report' : 'Save report'}</button>`)}
      <section class="card"><div class="form-grid"><label class="field">Project<select id="reportProject" class="control">${projects.map(p=>`<option value="${escapeHtml(p.name)}" ${p.name===state.selectedProject?'selected':''}>${escapeHtml(p.name)}</option>`).join('')}</select></label><label class="field">Report date<input id="reportDate" class="control" type="date" value="${escapeHtml(state.date)}" max="${state.user.role === 'Admin' ? '' : todayIndia()}" ${state.user.role === 'Admin' ? '' : 'readonly'}></label></div><div class="report-tabs"><button data-action="report-tab" data-tab="workforce" class="${state.reportTab==='workforce'?'active':''}">Workforce (${state.report.workforce.length})</button><button data-action="report-tab" data-tab="materials" class="${state.reportTab==='materials'?'active':''}">Materials (${state.report.materials.length})</button><button data-action="report-tab" data-tab="cashFlow" class="${state.reportTab==='cashFlow'?'active':''}">Cash Flow (${state.report.cashFlow.length})</button></div><div id="reportEntries">${renderReportEntries()}</div>${state.reportTab !== 'cashFlow' ? `<div class="total-line">Total ${state.reportTab === 'workforce' ? 'workforce' : 'materials'}: <b>${money(reportSubtotal(state.report[state.reportTab], state.reportTab))}</b></div>` : ''}<button class="button outline small" data-action="add-entry">＋ Add ${state.reportTab === 'cashFlow' ? 'cash flow' : state.reportTab === 'workforce' ? 'workforce' : 'material'}</button></section>
      <section class="card"><label class="field">Site remarks<textarea id="reportRemarks" class="control" rows="3" placeholder="Add a note for this report">${escapeHtml(state.report.remarks)}</textarea></label></section><p id="reportStatus" class="muted" style="font-size:11px">${state.report.reportId ? `Existing report · ${escapeHtml(state.report.reportId)}` : 'New report'}</p>`;
  }
  function reportSubtotal(rows, kind) { return rows.reduce((sum,row)=>sum+(kind==='workforce'?number(row.count)*number(row.rate):number(row.quantity)*number(row.cost)),0); }
  function renderReportEntries() {
    const kind = state.reportTab, rows = state.report[kind] || [];
    if (!rows.length) return `<div class="empty-state">No ${kind === 'cashFlow' ? 'cash flow entries' : kind} added yet.</div>`;
    const fields = kind === 'workforce' ? [['name','Workforce'],['count','Count'],['rate','Rate'],['contractor','Contractor']] : kind === 'materials' ? [['name','Material'],['quantity','Quantity'],['unit','Unit'],['cost','Rate'],['vendor','Supplier'],['description','Description']] : [['paidTo','Paid to / Received from'],['amount','Amount'],['paymentMode','Payment mode'],['flowType','In / Out'],['note','Note']];
    return rows.map((row,index)=>`<div class="entry-card"><div class="entry-card-head"><b>${kind==='workforce'?'Workforce':kind==='materials'?'Material':'Cash flow'} ${index+1}</b><button class="button small danger" data-action="remove-entry" data-index="${index}">Remove</button></div><div class="entry-fields">${fields.map(([key,label])=>`<label>${label}${key==='flowType'?`<select data-list="${kind}" data-index="${index}" data-field="${key}"><option ${row[key]==='OUT'?'selected':''}>OUT</option><option ${row[key]==='IN'?'selected':''}>IN</option></select>`:`<input data-list="${kind}" data-index="${index}" data-field="${key}" value="${escapeHtml(row[key]||'')}" ${['count','rate','quantity','cost','amount'].includes(key)?'inputmode="decimal"':''}>`}</label>`).join('')}</div></div>`).join('');
  }
  function captureReportInputs() {
    $$('[data-list][data-field]').forEach(input => { const row = state.report[input.dataset.list]?.[Number(input.dataset.index)]; if (row) row[input.dataset.field] = input.value; });
    const remarks = $('#reportRemarks'); if (remarks) state.report.remarks = remarks.value;
  }
  async function saveReport() {
    captureReportInputs();
    const r = state.report;
    if (!state.selectedProject) return toast('Select a project first.');
    if (!r.workforce.length && !r.materials.length && !r.cashFlow.length && !r.remarks.trim()) return toast('Enter at least one report item or remark.');
    const payload = { date:dateDmy(state.date), project:state.selectedProject, remarks:r.remarks,
      workforce:r.workforce.map(x=>({name:x.name,count:x.count,rate:x.rate,contractor:x.contractor||''})),
      materials:r.materials.map(x=>({name:x.name,quantity:x.quantity,unit:x.unit||'Nos',cost:x.cost,vendor:x.vendor||'',description:x.description||''})),
      cashFlow:r.cashFlow.map(x=>({paidTo:x.paidTo,amount:x.amount,paymentMode:x.paymentMode||'',flowType:x.flowType||'OUT',note:x.note||''})) };
    if (r.reportId) { payload.action='updateReport'; payload.reportId=r.reportId; }
    const button = $('[data-action="save-report"]'); if (button) { button.disabled=true; button.textContent='Saving…'; }
    try {
      const result=await post(payload); if (!result.success) throw new Error(result.message||'Unable to save report');
      r.reportId=result.reportId||r.reportId; toast(result.message||'Report saved successfully.'); await renderReport({keepData:true});
    } catch(error) { toast(error.message); if(button)button.disabled=false; }
  }

  async function renderLibrary(page) {
    busy(`Loading ${page} library`);
    const action = page==='parties'?'partyList':page==='workforce'?'workforceList':'materialList';
    const result = await get(action);
    if (!result.success) throw new Error(result.message || 'Unable to load library');
    const items = result[page==='parties'?'parties':page] || [];
    const canEdit = state.user.role==='Admin';
    const title = page==='parties'?'Party Library':page==='workforce'?'Workforce Library':'Material Library';
    let rows='';
    if(page==='parties') rows=items.map(x=>`<tr><td><b>${escapeHtml(x.name)}</b><br><span class="muted">${escapeHtml(x.id)}</span></td><td>${escapeHtml(x.type)}</td><td>${escapeHtml(x.mobile||'—')}</td><td>${escapeHtml((x.assignedProjectIds||[]).join(', ')||'—')}</td><td><span class="tag ${x.status==='Active'?'good':''}">${escapeHtml(x.status||'Active')}</span></td>${canEdit?`<td><button class="button small outline" data-action="edit-library" data-page="parties" data-id="${escapeHtml(x.id)}">Edit</button></td>`:''}</tr>`).join('');
    else if(page==='workforce') rows=items.map(x=>`<tr><td><b>${escapeHtml(x.name)}</b><br><span class="muted">${escapeHtml(x.id)}</span></td><td>${escapeHtml(x.category||'Skilled')}</td><td>${escapeHtml(x.unit||'Person')}</td><td>${money(x.defaultRate)}</td><td>${escapeHtml(x.status||'Active')}</td>${canEdit?`<td><button class="button small outline" data-action="edit-library" data-page="workforce" data-id="${escapeHtml(x.id)}">Edit</button></td>`:''}</tr>`).join('');
    else rows=items.map(x=>`<tr><td><b>${escapeHtml(x.name)}</b><br><span class="muted">${escapeHtml(x.id)}</span></td><td>${escapeHtml(x.unit||'Nos')}</td><td>${money(x.unitCost)}</td><td>${escapeHtml(x.status||'Active')}</td>${canEdit?`<td><button class="button small outline" data-action="edit-library" data-page="materials" data-id="${escapeHtml(x.id)}">Edit</button></td>`:''}</tr>`).join('');
    const headers=page==='parties'?['Party','Type','Mobile','Assigned projects','Status']:page==='workforce'?['Workforce type','Category','Unit','Rate','Status']:['Material','Unit','Unit cost','Status'];
    content.innerHTML=`${pageHeader(title,'Reference data used when creating daily reports.',canEdit?`<button class="button primary" data-action="new-library" data-page="${page}">＋ Add ${page==='parties'?'party':page==='workforce'?'workforce':'material'}</button>`:'')}
      <section class="card"><div class="toolbar"><input class="control grow" id="librarySearch" placeholder="Search ${page}…"><span class="tag">${items.length} records</span></div>${items.length?`<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}${canEdit?'<th>Action</th>':''}</tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty-state"><b>No records found</b>This library is empty.</div>'}</section>`;
  }
  function openLibraryForm(page, item = {}) {
    const isEdit=Boolean(item.id); const title=page==='parties'?'Party':page==='workforce'?'Workforce type':'Material';
    let fields='';
    if(page==='parties') fields=`<div class="form-grid"><label class="field">Name<input name="name" required value="${escapeHtml(item.name||'')}"></label><label class="field">Type<select name="type">${['Supplier','Contractor','Client','Others'].map(v=>`<option ${item.type===v?'selected':''}>${v}</option>`).join('')}</select></label><label class="field">Mobile<input name="mobile" value="${escapeHtml(item.mobile||'')}"></label><label class="field">GSTIN<input name="gstin" value="${escapeHtml(item.gstin||'')}"></label><label class="field full-span">Assigned projects<select name="projects" multiple size="4">${state.projects.map(p=>`<option value="${escapeHtml(p.id)}" ${(item.assignedProjectIds||[]).includes(p.id)?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(p.id)}</option>`).join('')}</select><small class="muted">Use Ctrl or ⌘ to select multiple projects.</small></label><label class="field full-span">Address<textarea name="address">${escapeHtml(item.address||'')}</textarea></label><label class="field full-span">Notes<textarea name="notes">${escapeHtml(item.notes||'')}</textarea></label><label class="field">Status<select name="status"><option>Active</option><option ${item.status==='Inactive'?'selected':''}>Inactive</option></select></label></div>`;
    else if(page==='workforce') fields=`<div class="form-grid"><label class="field">Name<input name="name" required value="${escapeHtml(item.name||'')}"></label><label class="field">Category<select name="category">${['Skilled','Unskilled','Semi-skilled','Other'].map(v=>`<option ${item.category===v?'selected':''}>${v}</option>`).join('')}</select></label><label class="field">Unit<input name="unit" value="${escapeHtml(item.unit||'Person')}"></label><label class="field">Default rate<input name="defaultRate" inputmode="decimal" value="${escapeHtml(item.defaultRate||'')}"></label><label class="field">Status<select name="status"><option>Active</option><option ${item.status==='Inactive'?'selected':''}>Inactive</option></select></label></div>`;
    else fields=`<div class="form-grid"><label class="field">Name<input name="name" required value="${escapeHtml(item.name||'')}"></label><label class="field">Unit<input name="unit" value="${escapeHtml(item.unit||'Nos')}"></label><label class="field">Unit cost<input name="unitCost" inputmode="decimal" value="${escapeHtml(item.unitCost||'0')}"></label><label class="field">Status<select name="status"><option>Active</option><option ${item.status==='Inactive'?'selected':''}>Inactive</option></select></label></div>`;
    openModal(`${isEdit?'EDIT':'NEW'} LIBRARY RECORD`,`${isEdit?'Edit':'Add'} ${title}`,fields,`<button class="button outline" value="cancel">Cancel</button><button class="button primary" type="button" data-action="submit-library" data-page="${page}">${isEdit?'Save changes':'Add record'}</button>`);
    $('#modal').dataset.id=item.id||'';
  }
  async function submitLibrary(page) {
    const form=$('#modalBody'); const data=formDataJson(form); const id=modal.dataset.id||'';
    let payload,action;
    if(page==='parties') { action='saveParty'; payload={id,name:data.name,type:data.type,mobile:data.mobile,gstin:data.gstin,address:data.address,notes:data.notes,status:data.status,assignedProjectIds:[...form.querySelector('[name="projects"]').selectedOptions].map(o=>o.value)}; }
    else if(page==='workforce') { action='saveWorkforce'; payload={id,name:data.name,category:data.category,unit:data.unit,defaultRate:data.defaultRate,status:data.status}; }
    else { action='saveMaterial'; payload={id,name:data.name,unit:data.unit,unitCost:data.unitCost,status:data.status}; }
    try { const result=await post({action,...payload}); if(!result.success)throw new Error(result.message||'Unable to save'); modal.close(); delete state.caches[page]; toast(result.message||'Saved'); goto(page); }
    catch(error){toast(error.message);}
  }

  async function renderTasks(options={}) {
    busy('Loading task schedule');
    const projects=state.projects.length?state.projects:await loadProjects();
    if(options.projectId)state.tasksProject=options.projectId;
    if(!projects.some(p=>p.id===state.tasksProject))state.tasksProject=projects[0]?.id||'';
    const result=state.tasksProject?await get('projectTasks',{projectId:state.tasksProject}):{success:true,tasks:[]};
    if(!result.success)throw new Error(result.message||'Unable to load tasks');
    const tasks=result.tasks||[];
    const canEdit=state.user.role==='Admin';
    content.innerHTML=`${pageHeader('Task Schedules','Review project tasks and update progress.',canEdit?'<button class="button primary" data-action="new-task">＋ Add task</button>':'')}<section class="card"><div class="toolbar"><label class="field grow">Project<select id="tasksProject" class="control">${projects.map(p=>`<option value="${escapeHtml(p.id)}" ${p.id===state.tasksProject?'selected':''}>${escapeHtml(p.name)}</option>`).join('')}</select></label></div>${tasks.length?tasks.map(task=>`<article class="task-item"><div class="task-item-top"><main><h3>${escapeHtml(task.title)}</h3><p>${escapeHtml(task.description||'No description')}<br>${escapeHtml(task.startDate)} – ${escapeHtml(task.endDate)}</p><div class="progress"><i style="width:${Math.max(0,Math.min(100,number(task.progress)))}%"></i></div><small class="muted">${number(task.progress)}% complete</small></main>${canEdit?`<button class="button small outline" data-action="set-progress" data-id="${escapeHtml(task.taskId)}" data-progress="${number(task.progress)}">Update</button>`:`<div class="row-actions"><button class="button small outline" data-action="bump-progress" data-id="${escapeHtml(task.taskId)}" data-change="-10">−</button><button class="button small outline" data-action="bump-progress" data-id="${escapeHtml(task.taskId)}" data-change="10">＋</button></div>`}</div>${task.comments?`<p style="margin-top:9px"><b>Latest update:</b> ${escapeHtml(task.comments)}</p>`:''}<div class="subtask-list">${(task.subtasks||[]).map(sub=>`<label class="subtask"><input type="checkbox" data-action="toggle-subtask" data-task="${escapeHtml(task.taskId)}" data-subtask="${escapeHtml(sub.subtaskId)}" ${sub.completed?'checked':''}>${escapeHtml(sub.title)}</label>`).join('')}</div><div class="row-actions" style="margin-top:10px"><button class="button small outline" data-action="new-subtask" data-id="${escapeHtml(task.taskId)}">＋ Subtask</button></div></article>`).join(''):'<div class="empty-state"><b>No scheduled tasks</b>There are no tasks for this project.</div>'}</section>`;
  }
  async function createTask() {
    const html=`<div class="form-grid"><label class="field full-span">Project<select name="projectId" required>${state.projects.map(p=>`<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}</select></label><label class="field full-span">Task title<input name="title" required></label><label class="field full-span">Description<textarea name="description"></textarea></label><label class="field">Start date<input name="startDate" type="date" required></label><label class="field">End date<input name="endDate" type="date" required></label></div>`;
    openModal('PROJECT TASK','Create task schedule',html,`<button class="button outline" value="cancel">Cancel</button><button class="button primary" type="button" data-action="submit-task">Create task</button>`);
  }

  async function renderSummaries(options={}) {
    busy('Loading project summaries');
    const result=await get('androidSummaryProjects'); if(!result.success)throw new Error(result.message||'Unable to load projects');
    state.projects=result.projects||[];
    if(options.projectId)state.summaryProject=options.projectId;
    if(!state.projects.some(p=>p.id===state.summaryProject))state.summaryProject=state.projects[0]?.id||'';
    if(!state.summaryProject){content.innerHTML=`${pageHeader('Project Summaries','Review monthly project activity and party balances.')}<div class="empty-state">No assigned projects.</div>`;return;}
    const summary=await get('androidProjectSummary',{projectId:state.summaryProject}); if(!summary.success)throw new Error(summary.message||'Unable to load summary');
    const monthKeys=Object.keys(summary.months||{}).sort().reverse();
    const p=summary.project||{}; const parties=summary.parties||[];
    content.innerHTML=`${pageHeader('Project Summary','Monthly cost, cash flow, reports, and party balances.',`<button class="button outline" data-action="custom-report">Custom period report</button>`)}<section class="card"><div class="toolbar"><label class="field grow">Project<select id="summaryProject" class="control">${state.projects.map(x=>`<option value="${escapeHtml(x.id)}" ${x.id===state.summaryProject?'selected':''}>${escapeHtml(x.name)}</option>`).join('')}</select></label><span class="tag">${escapeHtml(p.status||'')}</span></div><h2 style="font-size:17px;margin:0 0 4px">${escapeHtml(p.name||'')}</h2><p class="muted" style="font-size:11px">${escapeHtml(p.client||'')} · ${escapeHtml(p.location||'')}</p><p style="font-size:11px">${escapeHtml(p.scope||'')}</p></section><section class="grid metrics"><article class="metric"><span>WORKFORCE</span><strong>${money(monthKeys.reduce((s,k)=>s+number(summary.months[k].workforceBillAmount),0))}</strong></article><article class="metric"><span>MATERIALS</span><strong>${money(monthKeys.reduce((s,k)=>s+(summary.months[k].materials||[]).reduce((a,x)=>a+number(x.total),0),0))}</strong></article><article class="metric"><span>CASH OUT</span><strong>${money(monthKeys.reduce((s,k)=>s+number(summary.months[k].cashOut),0))}</strong></article></section><section class="card"><div class="card-head"><h2>Monthly breakdown</h2></div>${monthKeys.length?`<div class="month-grid">${monthKeys.map(key=>{const m=summary.months[key];return `<article class="month-card"><h3>${escapeHtml(new Date(`${key}-01T12:00:00`).toLocaleDateString('en-IN',{month:'long',year:'numeric'}))}</h3><div class="month-kpis"><span>Workforce<b>${money(m.workforceBillAmount)}</b></span><span>Materials<b>${money((m.materials||[]).reduce((s,x)=>s+number(x.total),0))}</b></span><span>Cash in<b>${money(m.cashIn)}</b></span><span>Cash out<b>${money(m.cashOut)}</b></span><span>Other expenses<b>${money(m.otherEligibleExpenses)}</b></span><span>Reports<b>${(m.reports||[]).length}</b></span></div></article>`}).join('')}</div>`:'<div class="empty-state">No monthly reports recorded for this project.</div>'}</section><section class="card"><div class="card-head"><h2>Party balances</h2>${state.user.role==='Admin'?'<button class="button small outline" data-action="ledger-entry">＋ Ledger entry</button>':''}</div>${parties.length?`<div class="table-wrap"><table><thead><tr><th>Party</th><th>Type</th><th>Balance</th><th>Bill amount</th><th>Balance type</th></tr></thead><tbody>${parties.map(x=>`<tr><td>${escapeHtml(x.name)}</td><td>${escapeHtml(x.type)}</td><td>${money(x.balance)}</td><td>${money(x.billAmount)}</td><td>${escapeHtml(x.balanceType)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No party balances to show.</div>'}</section>`;
  }

  async function renderManagement() {
    if(state.user.role!=='Admin')return goto('dashboard');
    busy('Loading administration');
    const [users,projects,status]=await Promise.all([get('adminUsers'),get('adminProjects'),get('adminSystemStatus')]);
    if(!users.success)throw new Error(users.message||'Unable to load users');
    if(!projects.success)throw new Error(projects.message||'Unable to load projects');
    state.adminUsers=users.users||[];state.adminProjects=projects.projects||[];state.adminStatus=status;
    const userRows=state.adminUsers.map(x=>`<tr><td><b>${escapeHtml(x.displayName)}</b><br><span class="muted">${escapeHtml(x.id)}</span></td><td>${escapeHtml(x.username)}</td><td>${escapeHtml(x.role)}</td><td>${escapeHtml(x.status)}</td><td class="row-actions"><button class="button small outline" data-action="edit-user" data-id="${escapeHtml(x.id)}">Edit</button><button class="button small outline" data-action="reset-user" data-id="${escapeHtml(x.id)}">Reset password</button>${x.status==='Active'&&x.id!==state.user.id?`<button class="button small danger" data-action="deactivate-user" data-id="${escapeHtml(x.id)}">Deactivate</button>`:''}</td></tr>`).join('');
    const projectRows=state.adminProjects.map(x=>`<tr><td><b>${escapeHtml(x.name)}</b><br><span class="muted">${escapeHtml(x.id)}</span></td><td>${escapeHtml(x.client||'—')}</td><td>${escapeHtml(x.location||'—')}</td><td>${escapeHtml(x.status||'—')}</td><td class="row-actions"><button class="button small outline" data-action="edit-project" data-id="${escapeHtml(x.id)}">Edit</button><button class="button small outline" data-action="client-access" data-id="${escapeHtml(x.id)}">Client access</button><button class="button small danger" data-action="delete-project" data-id="${escapeHtml(x.id)}">Delete</button></td></tr>`).join('');
    content.innerHTML=`${pageHeader('Admin Management','Manage user access, projects, and system backups.',`<button class="button outline" data-action="backup">Create backup</button><button class="button small danger" data-action="reset-data">Reset transactions</button><button class="button small danger" data-action="reset-app">Full reset</button><button class="button primary" data-action="new-project">＋ Add project</button><button class="button primary" data-action="new-user">＋ Add user</button>`)}<section class="grid metrics"><article class="metric"><span>USERS</span><strong>${state.adminUsers.length}</strong></article><article class="metric"><span>PROJECTS</span><strong>${state.adminProjects.length}</strong></article><article class="metric"><span>LAST BACKUP</span><strong style="font-size:13px">${escapeHtml(status.lastBackupAt||'Not available')}</strong></article></section><section class="card"><div class="card-head"><h2>Users</h2></div>${state.adminUsers.length?`<div class="table-wrap"><table><thead><tr><th>User</th><th>Login ID</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>${userRows}</tbody></table></div>`:'<div class="empty-state">No users.</div>'}</section><section class="card"><div class="card-head"><h2>Projects</h2></div>${state.adminProjects.length?`<div class="table-wrap"><table><thead><tr><th>Project</th><th>Client</th><th>Location</th><th>Status</th><th>Actions</th></tr></thead><tbody>${projectRows}</tbody></table></div>`:'<div class="empty-state">No projects.</div>'}</section>`;
  }

  function renderAreaStatement() {
    content.innerHTML=`${pageHeader('Area Statement','Plot area and rule-based building area calculator.')}<section class="card" style="padding:0;overflow:hidden"><iframe title="Area Statement calculator" src="area-statement.html" style="display:block;border:0;width:100%;height:calc(100dvh - 160px);min-height:650px;background:#f4f6f8"></iframe></section>`;
  }

  function openCustomReport() {
    const project = state.projects.find(item => item.id === state.summaryProject)?.name || '';
    const html = `<div class="form-grid"><label class="field full-span">Project<select name="project">${state.projects.map(item => `<option ${item.name === project ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select></label><label class="field">From<input type="date" name="from" required></label><label class="field">To<input type="date" name="to" value="${todayIndia()}" max="${todayIndia()}" required></label></div><div id="customReportOutput"></div>`;
    openModal('REPORTING', 'Custom period report', html, '<button class="button outline" value="cancel">Close</button><button class="button primary" type="button" data-action="run-custom-report">Generate report</button>');
  }
  async function runCustomReport() {
    const values = formDataJson($('#modalBody'));
    if (!values.from || !values.to || values.from > values.to) throw new Error('Choose a valid date range.');
    if ((Date.parse(values.to) - Date.parse(values.from)) / 86400000 + 1 > 366) throw new Error('Maximum report range is 366 days.');
    const result = await get('periodReport20P', { project: values.project, from: values.from, to: values.to });
    if (!result.success) throw new Error(result.message || 'Unable to generate report');
    const workforce = result.workforce || [], materials = result.materials || [], parties = result.parties || [];
    const output = `<section class="card" style="margin-top:14px"><b>${escapeHtml(values.project)}</b><p class="muted" style="font-size:10px">${escapeHtml(values.from)} — ${escapeHtml(values.to)}</p><div class="month-kpis"><span>Workforce<b>${money(workforce.reduce((sum,row)=>sum+number(row.total),0))}</b></span><span>Materials<b>${money(materials.reduce((sum,row)=>sum+number(row.total),0))}</b></span><span>Parties<b>${parties.length}</b></span><span>Reports<b>${(result.reports||[]).length}</b></span></div><h3 style="font-size:12px;margin:16px 0 7px">Workforce</h3><div class="table-wrap"><table><thead><tr><th>Name</th><th>Contractor</th><th>Count</th><th>Total</th></tr></thead><tbody>${workforce.map(row=>`<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.contractor||'—')}</td><td>${number(row.count)}</td><td>${money(row.total)}</td></tr>`).join('')||'<tr><td colspan="4">No workforce records</td></tr>'}</tbody></table></div><h3 style="font-size:12px;margin:16px 0 7px">Materials</h3><div class="table-wrap"><table><thead><tr><th>Material</th><th>Supplier</th><th>Quantity</th><th>Total</th></tr></thead><tbody>${materials.map(row=>`<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.vendor||'—')}</td><td>${number(row.quantity)} ${escapeHtml(row.unit||'')}</td><td>${money(row.total)}</td></tr>`).join('')||'<tr><td colspan="4">No material records</td></tr>'}</tbody></table></div><h3 style="font-size:12px;margin:16px 0 7px">Party balances</h3><div class="table-wrap"><table><thead><tr><th>Party</th><th>Type</th><th>Balance</th></tr></thead><tbody>${parties.map(row=>`<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.type)}</td><td>${money(row.balance)}</td></tr>`).join('')||'<tr><td colspan="3">No party records</td></tr>'}</tbody></table></div></section>`;
    $('#customReportOutput').innerHTML = output;
    $('#customReportOutput').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function openChangePassword() {
    const html = '<div class="form-grid"><label class="field full-span">Current password<input name="currentPassword" type="password" required autocomplete="current-password"></label><label class="field">New password<input name="newPassword" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label><label class="field">Confirm new password<input name="confirmPassword" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label></div>';
    openModal('ACCOUNT SECURITY', 'Change password', html, '<button class="button outline" value="cancel">Cancel</button><button class="button primary" type="button" data-action="change-password">Update password</button>');
  }
  async function changePassword() {
    const values = formDataJson($('#modalBody'));
    if (values.newPassword !== values.confirmPassword) throw new Error('New passwords do not match.');
    const result = await post({ action: 'changeOwnPassword', currentPassword: values.currentPassword, newPassword: values.newPassword });
    if (!result.success) throw new Error(result.message || 'Unable to change password');
    modal.close(); logout(); showLogin('Password changed. Sign in again.');
  }

  function openModal(eyebrow,title,html,footer) { $('#modalEyebrow').textContent=eyebrow;$('#modalTitle').textContent=title;$('#modalBody').innerHTML=html;$('#modalFoot').innerHTML=footer;modal.showModal(); }
  function formDataJson(root) {
    const result = {};
    $$('input[name],select[name],textarea[name]', root).forEach(control => {
      if (control instanceof HTMLSelectElement && control.multiple) result[control.name] = [...control.selectedOptions].map(option => option.value);
      else result[control.name] = control.value;
    });
    return result;
  }

  $('#loginForm').addEventListener('submit',async event=>{
    event.preventDefault();$('#loginMessage').textContent='';const submit=$('#loginForm button[type="submit"]');submit.disabled=true;submit.textContent='Signing in…';
    try { const response=await fetch(API_URL,{method:'POST',redirect:'follow',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({action:'login',username:$('#username').value.trim(),password:$('#password').value})});const result=await readResponse(response);if(!result.success)throw new Error(result.message||'Login failed');if(!result.token||!result.user)throw new Error('Invalid login response');saveSession(result);if($('#rememberLogin').checked)localStorage.setItem('erpLoginId',$('#username').value.trim());else localStorage.removeItem('erpLoginId');$('#password').value='';showApplication();}
    catch(error){$('#loginMessage').textContent=error.message||'Unable to connect to the ERP service.';}
    finally{submit.disabled=false;submit.textContent='Sign in';}
  });
  $('#togglePassword').addEventListener('click',()=>{const input=$('#password');input.type=input.type==='password'?'text':'password';});
  $('#logoutButton').addEventListener('click',logout);
  $('#changePasswordButton').addEventListener('click',openChangePassword);
  $('#menuToggle').addEventListener('click',()=>{$('#sideNav').classList.toggle('open');$('#navScrim').classList.toggle('visible');});
  $('#navScrim').addEventListener('click',closeNav);
  $('#navigation').addEventListener('click',event=>{const button=event.target.closest('[data-page]');if(button)goto(button.dataset.page);});
  $('#modalForm').addEventListener('submit',event=>{event.preventDefault();});
  document.addEventListener('change',async event=>{
    const target=event.target;
    if(target.id==='reportProject'){captureReportInputs();state.selectedProject=target.value;await renderReport();}
    if(target.id==='reportDate'){captureReportInputs();state.date=target.value;await renderReport();}
    if(target.id==='summaryProject'){state.summaryProject=target.value;await renderSummaries();}
    if(target.id==='tasksProject'){state.tasksProject=target.value;await renderTasks();}
    if(target.matches('[data-action="toggle-subtask"]')){const task=target.dataset.task, subtask=target.dataset.subtask;try{const r=await post({action:'toggleTaskSubtask',projectId:state.tasksProject,taskId:task,subtaskId:subtask,completed:target.checked});if(!r.success)throw new Error(r.message);toast('Subtask updated');}catch(e){target.checked=!target.checked;toast(e.message);}}
  });
  document.addEventListener('input',event=>{if(event.target.id==='librarySearch'){const q=event.target.value.toLowerCase();$$('tbody tr').forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(q));}});

  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action;
    try {
      if(action==='refresh-dashboard')return renderDashboard();
      if(action==='new-report')return goto('report');
      if(action==='open-summary')return goto('summaries',{projectId:button.dataset.project});
      if(action==='open-report')return goto('report',{projectId:button.dataset.project});
      if(action==='open-tasks')return goto('tasks',{projectId:button.dataset.project});
      if(action==='report-tab'){captureReportInputs();state.reportTab=button.dataset.tab;return renderReport({keepData:true});}
      if(action==='add-entry'){captureReportInputs();const kind=state.reportTab;state.report[kind].push(kind==='workforce'?{name:'',count:'',rate:'',contractor:''}:kind==='materials'?{name:'',quantity:'',unit:'Nos',cost:'',vendor:'',description:''}:{paidTo:'',amount:'',paymentMode:'',flowType:'OUT',note:''});return renderReport({keepData:true});}
      if(action==='remove-entry'){captureReportInputs();state.report[state.reportTab].splice(Number(button.dataset.index),1);return renderReport({keepData:true});}
      if(action==='clear-report'){if(confirm('Clear all entries and remarks from this form?')){state.report={workforce:[],materials:[],cashFlow:[],reportId:'',remarks:''};return renderReport({keepData:true});}}
      if(action==='save-report')return saveReport();
      if(action==='new-library'){if(!state.projects.length)await loadProjects();return openLibraryForm(button.dataset.page);}
      if(action==='edit-library'){const page=button.dataset.page;if(!state.projects.length)await loadProjects();const result=await get(page==='parties'?'partyList':page==='workforce'?'workforceList':'materialList');const list=result[page==='parties'?'parties':page]||[];return openLibraryForm(page,list.find(x=>x.id===button.dataset.id)||{});}
      if(action==='submit-library')return submitLibrary(button.dataset.page);
      if(action==='new-task')return createTask();
      if(action==='submit-task'){const form=$('#modalBody');const d=formDataJson(form);const r=await post({action:'createProjectTask',...d});if(!r.success)throw new Error(r.message);modal.close();toast('Task created');return renderTasks({projectId:d.projectId});}
      if(action==='bump-progress'){const r=await post({action:'updateTaskProgress',projectId:state.tasksProject,taskId:button.dataset.id,change:Number(button.dataset.change)});if(!r.success)throw new Error(r.message);toast(r.message||'Progress updated');return renderTasks();}
      if(action==='set-progress'){const current=Number(button.dataset.progress);const value=prompt('Set task progress (0 to 100, in steps of 10):',String(current));if(value===null)return;const r=await post({action:'updateTaskStatus',projectId:state.tasksProject,taskId:button.dataset.id,progress:Number(value)});if(!r.success)throw new Error(r.message);toast(r.message||'Progress updated');return renderTasks();}
      if(action==='new-subtask'){const title=prompt('Subtask title');if(!title?.trim())return;const r=await post({action:'addTaskSubtask',projectId:state.tasksProject,taskId:button.dataset.id,title:title.trim()});if(!r.success)throw new Error(r.message);toast(r.message||'Subtask added');return renderTasks();}
      if(action==='new-user')return openUserForm();
      if(action==='edit-user')return openUserForm(state.adminUsers.find(x=>x.id===button.dataset.id));
      if(action==='new-project')return openProjectForm();
      if(action==='edit-project')return openProjectForm(state.adminProjects.find(x=>x.id===button.dataset.id));
      if(action==='submit-user')return submitUser();
      if(action==='submit-project')return submitProject();
      if(action==='reset-user'||action==='deactivate-user'){const user=state.adminUsers.find(x=>x.id===button.dataset.id);if(!user)return;const wording=action==='reset-user'?'Generate a temporary password and invalidate this user’s sessions?':'Deactivate this user?';if(!confirm(`${wording}\n\n${user.displayName} (${user.username})`))return;const r=await post({action:action==='reset-user'?'adminResetPassword':'adminDeactivateUser',id:user.id});if(!r.success)throw new Error(r.message);if(action==='reset-user'&&r.temporaryPassword)alert(`Temporary password: ${r.temporaryPassword}`);toast(r.message||'User updated');return renderManagement();}
      if(action==='delete-project'){const p=state.adminProjects.find(x=>x.id===button.dataset.id);if(!p||!confirm(`Delete ${p.name}? Projects with activity may not be deletable.`))return;const r=await post({action:'adminDeleteProject',projectId:p.id});if(!r.success)throw new Error(r.message);toast(r.message||'Project deleted');return renderManagement();}
      if(action==='client-access'){const p=state.adminProjects.find(x=>x.id===button.dataset.id);if(!p)return;const op=prompt(`Client access for ${p.name}: enter generate, reset, or revoke`,'generate');if(!op)return;const operation=op.trim().toLowerCase();if(!['generate','reset','revoke'].includes(operation))throw new Error('Choose generate, reset, or revoke.');const r=await post({action:'adminClientAccess',projectId:p.id,operation});if(!r.success)throw new Error(r.message);if(r.accessCode||r.code)alert(`Save this one-time access code: ${r.accessCode||r.code}`);toast(r.message||'Client access updated');return renderManagement();}
      if(action==='backup'){if(!confirm('Create a backup of the ERP spreadsheet now?'))return;button.disabled=true;const r=await post({action:'adminBackup'});if(!r.success)throw new Error(r.message);if(r.backupUrl)window.open(r.backupUrl,'_blank','noopener');toast(r.message||'Backup created');return renderManagement();}
      if(action==='reset-data'){if(!confirm('Clear all daily reports and transactions? Users, projects and libraries will remain. The server creates a backup first.'))return;if(!confirm('This cannot be undone from the app. Continue?'))return;const r=await post({action:'adminResetData'});if(!r.success)throw new Error(r.message);if(r.backupUrl)window.open(r.backupUrl,'_blank','noopener');toast(r.message||'Transactions reset');return renderManagement();}
      if(action==='reset-app'){if(!confirm('FULL RESET: this clears all project and business data. User login credentials are preserved, and the server creates a backup first.'))return;if(!confirm('All project, report, transaction and library data will be cleared. Continue?'))return;const r=await post({action:'adminResetApp'});if(!r.success)throw new Error(r.message);if(r.backupUrl)window.open(r.backupUrl,'_blank','noopener');toast(r.message||'Full reset completed');return logout();}
      if(action==='ledger-entry')return openLedgerEntry();
      if(action==='submit-ledger')return submitLedger();
      if(action==='custom-report')return openCustomReport();
      if(action==='run-custom-report')return runCustomReport();
      if(action==='change-password')return changePassword();
    } catch(error){toast(error.message||'Action failed');}
  });

  async function openUserForm(user={}) {
    if(!state.adminProjects.length){const r=await get('adminProjects');state.adminProjects=r.projects||[];}
    const assigned=user.assignedProjectIds||[];
    const html=`<div class="form-grid"><label class="field">Username<input name="username" required value="${escapeHtml(user.username||'')}"></label><label class="field">Display name<input name="displayName" required value="${escapeHtml(user.displayName||'')}"></label><label class="field">Role<select name="role"><option ${user.role==='Admin'?'selected':''}>Admin</option><option ${!user.role||user.role==='Supervisor'?'selected':''}>Supervisor</option></select></label><label class="field">Status<select name="status"><option>Active</option><option ${user.status==='Inactive'?'selected':''}>Inactive</option></select></label><label class="field full-span">Assigned projects<select name="assignedProjectIds" multiple size="5">${state.adminProjects.map(p=>`<option value="${escapeHtml(p.id)}" ${assigned.includes(p.id)?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(p.id)}</option>`).join('')}</select><small class="muted">Required for Supervisor accounts. Select multiple with Ctrl or ⌘.</small></label></div>`;
    openModal('USER ACCESS',user.id?'Edit user':'Add user',html,`<button class="button outline" value="cancel">Cancel</button><button class="button primary" type="button" data-action="submit-user" data-id="${escapeHtml(user.id||'')}">Save user</button>`);
  }
  async function submitUser(){const f=$('#modalBody');const d=formDataJson(f);d.id=$('[data-action="submit-user"]').dataset.id;d.assignedProjectIds=[...f.querySelector('[name="assignedProjectIds"]').selectedOptions].map(o=>o.value);if(d.role!=='Supervisor')d.assignedProjectIds=[];const r=await post({action:'adminSaveUser',...d});if(!r.success)throw new Error(r.message);modal.close();if(r.temporaryPassword)alert(`Temporary password for ${d.username}:\n\n${r.temporaryPassword}\n\nCopy it now. It will not be shown again.`);toast(r.message||'User saved');renderManagement();}
  async function openProjectForm(project={}) {
    const keys=['name','client','location','scope','pmcPercent','pmcContractorId','gstPercent','startDate','endDate','image','drawingsFolder','billsFolder'];
    const labels=['Project name','Client name','Location','Scope','PMC %','PMC contractor ID','GST %','Start date (dd/MM/yyyy)','End date (dd/MM/yyyy)','Image URL','Drawings folder URL or ID','Bills folder URL or ID'];
    let contractors=[];try{const parties=await get('partyList');contractors=(parties.parties||[]).filter(p=>p.type==='Contractor'&&(p.status==='Active'||p.id===project.pmcContractorId));}catch(_){ }
    const html=`<div class="form-grid">${keys.map((key,i)=>key==='pmcContractorId'?`<label class="field">PMC contractor<select name="${key}"><option value="">None</option>${contractors.map(p=>`<option value="${escapeHtml(p.id)}" ${project[key]===p.id?'selected':''}>${escapeHtml(p.name)} · ${escapeHtml(p.id)}</option>`).join('')}</select></label>`:`<label class="field ${['scope','image','drawingsFolder','billsFolder'].includes(key)?'full-span':''}">${labels[i]}<input name="${key}" ${i===0?'required':''} value="${escapeHtml(project[key]||'')}"></label>`).join('')}<label class="field">Status<select name="status">${['Active','Inactive','Completed','On Hold'].map(x=>`<option ${project.status===x?'selected':''}>${x}</option>`).join('')}</select></label></div>`;
    openModal('PROJECT SETUP',project.id?'Edit project':'Add project',html,`<button class="button outline" value="cancel">Cancel</button><button class="button primary" type="button" data-action="submit-project" data-id="${escapeHtml(project.id||'')}">Save project</button>`);
  }
  async function submitProject(){const d=formDataJson($('#modalBody'));d.id=$('[data-action="submit-project"]').dataset.id;const r=await post({action:'adminSaveProject',...d});if(!r.success)throw new Error(r.message);modal.close();toast(r.message||'Project saved');renderManagement();}
  async function openLedgerEntry(){const parties=await get('androidPartyLedger',{projectId:state.summaryProject});if(!parties.success)throw new Error(parties.message);const html=`<div class="form-grid"><label class="field">Party<select name="partyId">${(parties.parties||[]).map(p=>`<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} · ${escapeHtml(p.type)}</option>`).join('')}</select></label><label class="field">Entry type<select name="entryType"><option>BILL</option><option>SETTLEMENT</option></select></label><label class="field">Date<input name="date" placeholder="dd/MM/yyyy" value="${dateDmy(todayIndia())}"></label><label class="field">Amount<input name="amount" inputmode="decimal" required></label><label class="field full-span">Description<textarea name="description"></textarea></label></div>`;openModal('PARTY LEDGER','Add ledger entry',html,`<button class="button outline" value="cancel">Cancel</button><button class="button primary" type="button" data-action="submit-ledger">Save entry</button>`);}
  async function submitLedger(){const d=formDataJson($('#modalBody'));const r=await post({action:'saveLedgerEntry',projectId:state.summaryProject,...d});if(!r.success)throw new Error(r.message);modal.close();toast(r.message||'Ledger entry saved');renderSummaries();}

  $('#reportProject').addEventListener('change',()=>{});
  function updateConnectivity() {
    const online = navigator.onLine;
    $('#connectivityDot').classList.toggle('offline', !online);
    $('#connectivityLabel').textContent = online ? 'Online · ERP service' : 'Offline · app shell available';
  }
  window.addEventListener('online', updateConnectivity);
  window.addEventListener('offline', updateConnectivity);
  updateConnectivity();
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); installPrompt = event; $('#installButton').hidden = false;
  });
  $('#installButton').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; $('#installButton').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#installButton').hidden = true; toast('IDEA ERP Lite installed.'); });
  setInterval(()=>{if(state.token&&!sessionValid())expireSession();},15000);
  if ('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
  if (sessionValid()) showApplication(); else showLogin('');
})();
