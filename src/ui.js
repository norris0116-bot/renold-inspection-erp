import { getDashboardMetrics, getTaskRisks, canUserManageCommercial, canUserManageMaterials, canUserManageQuality } from "./rules.js";
import { roles } from "./data.js";

export function renderLogin(root, error = "") {
  root.innerHTML = `
    <main class="login-page">
      <form class="login-panel" data-form="login">
        <div>
          <p class="eyebrow">RENOLD 第三方质检</p>
          <h1>检验任务 ERP</h1>
          <p class="muted">管理检验预约、资料完整性、报告发送、供应商统计和基础资料。</p>
        </div>
        ${error ? `<div class="alert">${escapeHtml(error)}</div>` : ""}
        <label>账号<input name="username" value="norris.you@kas.group" autocomplete="username"></label>
        <label>密码<input name="password" value="123456" type="password" autocomplete="current-password"></label>
        <button class="primary" type="submit">登录</button>
      </form>
    </main>
  `;
}

export function renderShell(root, state, user, view, selectedTaskId, filters = {}, stats = null) {
  const selectedTask = state.tasks.find((task) => task.id === selectedTaskId) || state.tasks[0];
  root.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <strong>RENOLD 质检 ERP</strong>
          <span>${escapeHtml(user.name)} · ${escapeHtml(user.title || user.role)}</span>
        </div>
        ${navButton("dashboard", "工作台", view)}
        ${navButton("task-list", "检验任务", view)}
        ${navButton("materials", "物料管理", view)}
        ${navButton("stats", "统计分析", view)}
        ${navButton("settings", "基础资料", view)}
        <button class="ghost" data-action="logout">退出</button>
      </aside>
      <main class="main">${renderView(state, user, view, selectedTask, filters, stats)}</main>
    </div>
  `;
}

function renderView(state, user, view, selectedTask, filters, stats) {
  if (view === "tasks" || view === "task-list") return renderTaskList(state, filters);
  if (view === "task-new") return renderTaskNew(state, filters);
  if (view === "detail") return renderDetailV2(state, user, selectedTask);
  if (view === "order-edit") return canUserManageCommercial(user) ? renderOrderEdit(state, selectedTask) : renderForbidden("无权修改订单内容");
  if (view === "materials") return renderMaterials(state, user, filters);
  if (view === "material-new") return canUserManageMaterials(user) ? renderMaterialNew(state) : renderMaterialReadOnlyNotice();
  if (view === "material-detail") return renderMaterialDetail(state, user, filters);
  if (view === "material-edit") return canUserManageMaterials(user) ? renderMaterialEdit(state, filters) : renderMaterialReadOnlyNotice();
  if (view === "material-drawing-change") return canUserManageMaterials(user) ? renderMaterialDrawingChange(state, filters) : renderMaterialReadOnlyNotice();
  if (view === "billing") return renderForbidden("月度计费模块已暂时取消。");
  if (view === "stats") return renderStats(state, filters, stats);
  if (view === "settings") return renderSettings(state, user);
  return renderDashboard(state);
}

function renderDashboard(state) {
  const metrics = getDashboardMetrics(state.tasks, new Date("2026-06-17"));
  return `
    <section class="page-head">
      <div><p class="eyebrow">工作台</p><h1>检验执行概览</h1></div>
      <button class="ghost" data-action="reset-demo">重置演示数据</button>
    </section>
    <section class="metric-grid">
      ${metric("本周待检验", metrics.thisWeekInspections)}
      ${metric("下周待检验", metrics.nextWeekInspections)}
      ${metric("资料缺失", metrics.missingDocuments, "warn")}
      ${metric("报告未发送", metrics.reportsNotSent, "danger")}
      ${metric("待客户确认", metrics.waitingCustomer, "warn")}
      ${metric("待复检", metrics.waitingReinspection, "danger")}
      ${metric("待纳入账单", metrics.readyForBilling)}
      ${metric("已开票未收款", metrics.unpaidInvoices, "danger")}
    </section>
  `;
}

function renderTaskTabs(active) {
  return `
    <div class="tab-row">
      <button class="${active === "task-new" ? "primary" : "ghost"}" data-view="task-new">新增检验任务</button>
      <button class="${active === "task-list" ? "primary" : "ghost"}" data-view="task-list">任务列表</button>
    </div>
  `;
}

function renderTaskNew(state, filters = {}) {
  const materials = filterTaskPickerMaterials(state, filters);
  return `
    <section class="page-head">
      <div><p class="eyebrow">检验任务</p><h1>新增检验任务</h1></div>
      ${renderTaskTabs("task-new")}
    </section>
    <form class="panel stack-form task-create-form" data-form="create-task">
      <div class="form-grid task-meta-grid">
        <label>RENOLD PO<input name="renoldPo" placeholder="RNL-45900"></label>
        <label>供应商${select("supplierId", state.suppliers.map((item) => ({ value: item.id, label: item.name })), "")}</label>
        <label>订单日期<input name="orderDate" type="date"></label>
        <label>客户期望交货时间<input name="customerExpectedDeliveryDate" type="date"></label>
      </div>
      <div class="panel subpanel task-material-panel">
        <div class="panel-head"><h2>物料筛选</h2><span>可选择多个物料，不拆分 PO</span></div>
        <div class="filter-row task-material-filter-row">
          <input name="taskMaterialQuery" data-action="task-material-filter" placeholder="输入零件号、图纸号、物料名称" value="${escapeAttr(filters.taskMaterialQuery || "")}">
          <select name="taskMaterialSupplierId" data-action="task-material-filter">
            <option value="all">全部供应商</option>
            ${state.suppliers.map((supplier) => `<option value="${escapeAttr(supplier.id)}" ${filters.taskMaterialSupplierId === supplier.id ? "selected" : ""}>${escapeHtml(supplier.name)}</option>`).join("")}
          </select>
        </div>
        <div class="table-wrap">
          <table class="task-material-table">
            <thead><tr><th>选择</th><th>物料</th><th>零件号</th><th>客户图纸</th><th>供应商图纸</th><th>供应商</th><th>数量</th><th>产品单价</th></tr></thead>
            <tbody>
              ${materials.map((material) => `
                <tr data-task-material-row data-search="${escapeAttr(searchText([material.name, material.partNo, material.drawingNo, material.customerDrawingNo, material.supplierDrawingNo, supplierName(state, material.supplierId)]))}" data-supplier-id="${escapeAttr(material.supplierId)}">
                  <td><input type="checkbox" name="materialId" value="${escapeAttr(material.id)}"></td>
                  <td>${escapeHtml(material.name)}</td>
                  <td>${escapeHtml(material.partNo)}</td>
                  <td>${escapeHtml(material.customerDrawingNo || "-")}</td>
                  <td>${escapeHtml(material.supplierDrawingNo || "-")}</td>
                  <td>${escapeHtml(supplierName(state, material.supplierId))}</td>
                  <td><input class="compact-input" name="quantity-${escapeAttr(material.id)}" type="number" min="1" value="1"></td>
                  <td><input class="compact-input" name="price-${escapeAttr(material.id)}" type="number" min="0" step="0.01" value="${escapeAttr(material.supplierUnitPrice || 0)}"></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="task-create-actions"><button class="primary" type="submit">建立任务</button></div>
    </form>
  `;
}

function renderTaskList(state, filters = {}) {
  const tasks = state.tasks;
  return `
    <section class="page-head">
      <div><p class="eyebrow">检验任务</p><h1>任务列表</h1></div>
      ${renderTaskTabs("task-list")}
    </section>
    <section class="panel">
      <div class="filter-row">
        <input name="taskQuery" data-action="task-filter" placeholder="搜索订单、供应商、物料、零件号" value="${escapeAttr(filters.taskQuery || "")}">
        <select name="taskSupplierId" data-action="task-filter">
          <option value="all">全部供应商</option>
          ${state.suppliers.map((supplier) => `<option value="${escapeAttr(supplier.id)}" ${filters.taskSupplierId === supplier.id ? "selected" : ""}>${escapeHtml(supplier.name)}</option>`).join("")}
        </select>
        <input name="taskMonth" data-action="task-filter" type="month" value="${escapeAttr(filters.taskMonth || "")}">
        <select name="taskStatus" data-action="task-filter">
          <option value="active" ${!filters.taskStatus || filters.taskStatus === "active" ? "selected" : ""}>当前任务</option>
          <option value="archived" ${filters.taskStatus === "archived" ? "selected" : ""}>已归档</option>
          <option value="all" ${filters.taskStatus === "all" ? "selected" : ""}>全部</option>
        </select>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>PO</th><th>供应商</th><th>物料</th><th>计划日期</th><th>状态</th><th>报告</th><th>操作</th></tr></thead>
          <tbody>
            ${tasks.map((task, index) => `
              <tr data-task-row data-search="${escapeAttr(taskSearchText(state, task))}" data-supplier-id="${escapeAttr(task.supplierId)}" data-task-date="${escapeAttr(task.plannedInspectionDate || task.orderDate || "")}" data-archived="${task.status === "已收款关闭" || task.billingStatus === "已收款"}">
                <td>${escapeHtml(task.renoldPo)}</td>
                <td>${escapeHtml(supplierName(state, task.supplierId))}</td>
                <td>${escapeHtml(task.productName)}</td>
                <td>${escapeHtml(task.plannedInspectionDate)}</td>
                <td>${badge(task.status)}</td>
                <td>${escapeHtml(task.reportStatus || "未开始")}</td>
                <td><button class="ghost" data-view="detail" data-task-index="${index}">打开</button></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderDetailV2(state, user, task) {
  if (!task) return renderForbidden("未找到任务");
  const qualityEditable = canUserManageQuality(user);
  const commercialEditable = canUserManageCommercial(user);
  const reminders = getTaskIncompleteReminders(task);
  return `
    <section class="page-head">
      <div><p class="eyebrow">任务详情</p><h1>${escapeHtml(task.renoldPo)}</h1></div>
      <button class="ghost" data-view="task-list">返回任务列表</button>
    </section>
    ${renderTaskMaterialOverview(state, task, commercialEditable)}
    ${reminders.length ? `<section class="alert"><strong>资料待完善：</strong>${reminders.map(escapeHtml).join("、")}</section>` : ""}
    ${renderOperationalWorkflowV2(state, task, { qualityEditable, commercialEditable })}
    ${renderMaterialDocuments(state, task)}
  `;
}

function renderTaskMaterialOverview(state, task, commercialEditable) {
  const lines = getTaskLines(state, task);
  const supplier = state.suppliers.find((item) => item.id === task.supplierId) || {};
  const total = lines.reduce((sum, line) => sum + Number(line.lineAmount || Number(line.quantity || 0) * Number(line.supplierUnitPrice || 0)), 0);
  return `
    <section class="panel">
      <div class="panel-head"><h2>订单物料明细</h2><span>总价：${money(total)}</span></div>
      <div class="material-summary">
        <div><span>供应商信息</span><strong>${escapeHtml(supplier.name || task.supplierId || "-")}</strong></div>
        <div><span>联系人</span><strong>${escapeHtml(supplier.contact || "-")}</strong></div>
        <div><span>电子邮箱</span><strong>${escapeHtml(supplier.email || "-")}</strong></div>
        <div><span>下单时间</span><strong>${escapeHtml(task.orderDate || "-")}</strong></div>
        <div><span>客户期望交货时间</span><strong>${escapeHtml(task.customerExpectedDeliveryDate || "-")}</strong></div>
        <div><span>供应商承诺交货时间</span><strong>${escapeHtml(task.supplierConfirmedShipDate || "-")}</strong></div>
        <div><span>订单版本</span><strong>${escapeHtml(task.orderVersion || "V1")}</strong></div>
        <div><span>物料项数</span><strong>${lines.length}</strong></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>物料</th><th>零件号</th><th>客户图纸</th><th>供应商图纸</th><th>QCP</th><th>数量</th><th>单价</th><th>小计</th></tr></thead>
          <tbody>
            ${lines.map((line) => `<tr><td>${escapeHtml(line.productName || line.name)}</td><td>${escapeHtml(line.partNo)}</td><td>${escapeHtml(line.customerDrawingNo)}</td><td>${escapeHtml(line.supplierDrawingNo)}</td><td>${escapeHtml(line.qcpNo)}</td><td>${escapeHtml(line.quantity)}</td><td>${money(line.supplierUnitPrice)}</td><td>${money(line.lineAmount)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
      <div class="order-summary-footer">
        <div class="total-line"><span>订单总价</span><strong>${money(total)}</strong></div>
        <div class="order-action-box">
          <span>订单操作</span>
          ${commercialEditable ? `<button class="primary" data-view="order-edit" type="button">修改订单内容</button>` : ""}
          <small>修改会自动记录</small>
        </div>
      </div>
    </section>
  `;
}

function renderPerMaterialReportInputs(state, task, editable) {
  const lines = getTaskLines(state, task);
  return `
    <section class="subpanel report-grid">
      <div class="panel-head"><h3>检验报告上传</h3><span>一个物料号对应一份报告</span></div>
      ${lines.map((line) => {
        const existing = (task.materialReports || []).find((item) => item.lineId === line.id || item.materialId === line.materialId) || {};
        const label = line.partNo || line.productName;
        return `
          <div class="report-upload">
            <div class="report-upload-head"><strong>${escapeHtml(label)}</strong><span>${escapeHtml(existing.name || existing.url || "未上传")}</span></div>
            <label class="file-drop">
              <input name="reportFile-${escapeAttr(line.id)}" type="file" multiple ${editable ? "" : "disabled"}>
              <span>拖拽或选择报告文件</span>
              <small>支持 PDF、图片、Word、Excel 等报告附件</small>
            </label>
            <label>报告链接/备注<input name="reportFileText-${escapeAttr(line.id)}" value="${escapeAttr(existing.url || existing.name || "")}" ${editable ? "" : "disabled"}></label>
          </div>
        `;
      }).join("")}
      <textarea name="reportFiles" hidden>${escapeHtml(reportAttachmentText(task))}</textarea>
    </section>
  `;
}

function renderOrderLinesEditor(state, task, lines) {
  const existingIds = new Set(lines.map((line) => line.materialId).filter(Boolean));
  const supplierMaterials = state.materials.filter((material) => material.supplierId === task.supplierId);
  const addableMaterials = supplierMaterials.filter((material) => !existingIds.has(material.id));
  return `
    <form data-form="order-lines-update" class="subpanel order-lines-editor">
      <div class="panel-head"><h3>修改订单物料</h3><span>可修改数量、单价，或从物料库新增品种</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>物料</th><th>零件号</th><th>数量</th><th>单价</th><th>小计</th></tr></thead>
          <tbody>
            ${lines.map((line) => `
              <tr>
                <td>
                  ${escapeHtml(line.productName || line.name)}
                  <input type="hidden" name="lineId" value="${escapeAttr(line.id)}">
                  <input type="hidden" name="lineMaterialId-${escapeAttr(line.id)}" value="${escapeAttr(line.materialId || "")}">
                </td>
                <td>${escapeHtml(line.partNo || "")}</td>
                <td><input class="compact-input" name="lineQuantity-${escapeAttr(line.id)}" type="number" min="0" step="1" value="${escapeAttr(line.quantity || 0)}"></td>
                <td><input class="compact-input" name="linePrice-${escapeAttr(line.id)}" type="number" min="0" step="0.01" value="${escapeAttr(line.supplierUnitPrice || 0)}"></td>
                <td>${money(line.lineAmount)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
      <div class="form-grid">
        <label>物料搜索<input name="addMaterialSearch" data-action="order-add-material-filter" placeholder="输入物料名、零件号、图纸号"></label>
        <label>新增品种
          <select name="addMaterialId" data-role="order-add-material-select" data-action="order-add-material-select">
            <option value="">不新增</option>
            ${supplierMaterials.map((material) => {
              const exists = existingIds.has(material.id);
              const label = `${material.name} / ${material.partNo} / ${drawingPairLabel(material)}${exists ? "（已在订单中）" : ""}`;
              const search = [material.name, material.partNo, material.drawingNo, material.customerDrawingNo, material.supplierDrawingNo, material.qcpNo].filter(Boolean).join(" ");
              return `<option value="${escapeAttr(material.id)}" data-search="${escapeAttr(search)}" data-price="${escapeAttr(material.supplierUnitPrice || 0)}" ${exists ? "disabled" : ""}>${escapeHtml(label)}</option>`;
            }).join("")}
          </select>
        </label>
        <label>新增数量<input name="addQuantity" type="number" min="1" step="1" value="1"></label>
        <label>新增单价<input name="addPrice" type="number" min="0" step="0.01" value="0"></label>
        <label class="wide">修改说明<input name="orderVersionNote" placeholder="例如：客户增加品种、修改数量或供应商调整单价"></label>
      </div>
      ${supplierMaterials.length ? `<small class="muted">仅显示 ${escapeHtml(supplierName(state, task.supplierId))} 的物料；已在订单中的物料会标注并禁止重复新增。</small>` : `<div class="inline-note"><span>当前供应商物料库为空。如需新增其它产品，请先维护物料库。</span><button class="ghost" type="button" data-view="material-new">去物料管理新增</button></div>`}
      <button class="primary" type="submit">保存物料明细</button>
    </form>
  `;
}

function renderOrderEdit(state, task) {
  if (!task) return renderForbidden("未找到任务");
  const lines = getTaskLines(state, task);
  return `
    <section class="page-head">
      <div><p class="eyebrow">任务详情</p><h1>修改订单内容</h1><p class="muted">${escapeHtml(task.renoldPo)}</p></div>
      <button class="ghost" data-view="detail">返回任务详情</button>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>订单基础信息</h2><span>保存后会写入操作记录</span></div>
      <form data-form="order-summary-update" class="inline-form">
        <label>下单时间<input name="orderDate" type="date" value="${escapeAttr(task.orderDate || "")}"></label>
        <label>客户期望交货时间<input name="customerExpectedDeliveryDate" type="date" value="${escapeAttr(task.customerExpectedDeliveryDate || "")}"></label>
        <label>供应商承诺交货时间<input name="supplierConfirmedShipDate" type="date" value="${escapeAttr(task.supplierConfirmedShipDate || "")}"></label>
        <label class="wide">修改说明<input name="orderVersionNote" placeholder="例如：客户更新交期、供应商重新承诺交货时间"></label>
        <button class="primary" type="submit">保存订单信息</button>
      </form>
    </section>
    <section class="panel">
      ${renderOrderLinesEditor(state, task, lines)}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>订单版本管理</h2><span>订单内容有改动时，系统自动升级版本并记录明细</span></div>
      <form data-form="order-version-update" class="inline-form">
        <label>当前版本<input name="orderVersion" value="${escapeAttr(task.orderVersion || "V1")}" readonly></label>
        <label class="wide">版本说明<input name="orderVersionNote" placeholder="如需补充版本说明，可填写后保存"></label>
        <button class="primary" type="submit">保存说明</button>
      </form>
      ${renderOrderVersionHistory(task)}
    </section>
  `;
}

function renderOrderVersionHistory(task) {
  const history = task.orderVersionHistory || [];
  if (!history.length) return `<div class="record-list"><strong>操作记录</strong><p class="muted">暂无版本修改记录</p></div>`;
  return `
    <div class="record-list order-history">
      <strong>操作记录</strong>
      ${history.map((item) => `
        <div class="record-item order-history-item">
          <span>${escapeHtml(item.at)}</span>
          <span>${escapeHtml(item.userName)}</span>
          <span>${escapeHtml(item.version)}</span>
          <span>${escapeHtml(item.note || "未填写说明")}</span>
          <span class="record-change">${escapeHtml(item.changes || "仅更新版本说明")}</span>
        </div>
      `).join("")}
    </div>
  `;
}

function renderReinspectionFields(task, lines, editable) {
  const selected = new Set(task.reinspectionMaterialIds || []);
  const reports = task.reinspectionReports || [];
  return `
    <div class="reinspection-box">
      <div class="panel-head"><h3>复检安排</h3><span>仅在客户要求复检/返工时填写</span></div>
      <div class="form-grid">
        <label>复检日期<input name="reinspectionPlannedDate" type="date" value="${escapeAttr(task.reinspectionPlannedDate || "")}" ${editable ? "" : "disabled"}></label>
        <label class="wide">复检说明<textarea name="reinspectionNote" ${editable ? "" : "disabled"}>${escapeHtml(task.reinspectionNote || "")}</textarea></label>
      </div>
      <div class="reinspection-lines">
        <strong>复检物料</strong>
        ${lines.map((line) => {
          const checked = selected.has(line.materialId);
          const existing = reports.find((item) => item.lineId === line.id || item.materialId === line.materialId) || {};
          return `
            <div class="reinspection-line">
              <label class="check-row"><input name="reinspectionMaterialId" type="checkbox" value="${escapeAttr(line.materialId || "")}" data-action="reinspection-material-toggle" ${checked ? "checked" : ""} ${editable ? "" : "disabled"}> ${escapeHtml(line.partNo || line.productName)}</label>
              <label class="file-drop">
                <input name="reinspectionReportFile-${escapeAttr(line.id)}" type="file" multiple data-reinspection-report-control ${editable && checked ? "" : "disabled"}>
                <span>上传该物料复检报告</span>
                <small>${escapeHtml(existing.name || existing.url || "未上传")}</small>
              </label>
              <label>复检报告链接/备注<input name="reinspectionReportText-${escapeAttr(line.id)}" value="${escapeAttr(existing.url || existing.name || "")}" data-reinspection-report-control ${editable && checked ? "" : "disabled"}></label>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderOperationalWorkflowV2(state, task, permissions = {}) {
  const { qualityEditable = false, commercialEditable = false } = permissions;
  const materialReady = getTaskLines(state, task).every((line) => line.customerDrawingNo && line.qcpNo);
  const bookingReady = Boolean(task.plannedInspectionDate && task.notifiedRenold);
  const inspectionDone = Boolean(task.actualInspectionDate);
  const inspectionLate = isAfterDate(task.actualInspectionDate, task.supplierConfirmedShipDate);
  const reportDone = getTaskLines(state, task).every((line) => (task.materialReports || []).some((report) => report.lineId === line.id || report.materialId === line.materialId));
  const taskLines = getTaskLines(state, task);
  const customerNeedsReinspection = task.customerDecision === "需要复检/返工";
  const customerDone = Boolean(task.sentToRenoldDate && task.customerDecision && task.customerDecision !== "待客户确认" && (!customerNeedsReinspection || task.reinspectionPlannedDate));
  return `
    <section class="panel" data-workflow-board>
      <div class="panel-head"><h2>流程推进</h2><span>按步骤推动任务，未完成步骤会保留待处理状态</span></div>
      <div class="workflow-board">
        ${workflowStepCard(1, "供应商承诺交货时间", "项目专员", Boolean(task.supplierConfirmedShipDate), commercialEditable ? `
          <form data-form="workflow-order-update" class="mini-form">
            <label>供应商承诺交货时间<input name="supplierConfirmedShipDate" type="date" value="${escapeAttr(task.supplierConfirmedShipDate || "")}"></label>
            <button class="primary" type="submit">保存承诺时间</button>
          </form>
        ` : `<p>供应商承诺交货时间：${escapeHtml(task.supplierConfirmedShipDate || "待确认")}</p>`)}
        ${workflowStepCard(2, "物料准备", "质量人员", materialReady, `<p>图纸、QCP、报告模板从物料管理库带出。</p><button class="ghost" data-view="materials" type="button">打开物料库</button>`)}
        ${workflowStepCard(3, "预约检验", "质量人员", bookingReady, qualityEditable ? `
          <form data-form="workflow-quality-update" class="mini-form">
            <input type="hidden" name="workflowAction" value="booking">
            <label>计划检验日期<input name="plannedInspectionDate" type="date" value="${escapeAttr(task.plannedInspectionDate || "")}"></label>
            <label><input name="notifiedRenold" type="checkbox" ${task.notifiedRenold ? "checked" : ""}> 已提前通知 RENOLD</label>
            <button class="primary" type="submit">保存预约节点</button>
          </form>
        ` : `<p>计划检验日期：${escapeHtml(task.plannedInspectionDate || "待预约")}</p>`)}
        ${workflowStepCard(4, "现场检验", "质量人员", inspectionDone, qualityEditable ? `
          <form data-form="workflow-quality-update" class="mini-form">
            <input type="hidden" name="workflowAction" value="inspection">
            <label>实际检验日期<input name="actualInspectionDate" type="date" value="${escapeAttr(task.actualInspectionDate || "")}"></label>
            ${inspectionLate ? `<div class="warn-note">检验日期晚于供应商承诺交货时间，可能影响交付，请及时协调。</div>` : ""}
            <p class="muted">现场细节和检验结论在逐物料检验报告中提交，此处只记录实际到厂日期。</p>
            <button class="primary" type="submit">保存检验日期</button>
          </form>
        ` : `<p>实际检验日期：${escapeHtml(task.actualInspectionDate || "待检验")}</p>${inspectionLate ? `<div class="warn-note">检验日期晚于供应商承诺交货时间，可能影响交付，请及时协调。</div>` : ""}<p>现场细节以检验报告为准</p>`)}
        ${workflowStepCard(5, "报告提交", "质量人员", reportDone, qualityEditable ? `
          <form data-form="workflow-quality-update" class="mini-form">
            <input type="hidden" name="workflowAction" value="report">
            ${renderPerMaterialReportInputs(state, task, true)}
            <button class="primary" type="submit">保存报告节点</button>
          </form>
        ` : `<p>${reportDone ? "报告已按物料提交" : "报告待按物料提交"}</p>`)}
        ${workflowStepCard(6, "客户确认", "项目专员", customerDone, commercialEditable ? `
          <form data-form="workflow-order-update" class="mini-form">
            <label>报告发送日期<input name="sentToRenoldDate" type="date" value="${escapeAttr(task.sentToRenoldDate || "")}"></label>
            <label>客户确认结果${select("customerDecision", ["待客户确认", "放行", "需要复检/返工"], task.customerDecision || "待客户确认", false, 'data-action="customer-decision-toggle"')}</label>
            <p class="muted ${customerNeedsReinspection ? "is-hidden" : ""}" data-reinspection-hint>选择“需要复检/返工”后，将显示复检物料、复检日期和复检报告上传窗口。</p>
            <div class="${customerNeedsReinspection ? "" : "is-hidden"}" data-reinspection-panel>${renderReinspectionFields(task, taskLines, true)}</div>
            <label><input name="renoldConfirmationRequired" type="checkbox" ${task.renoldConfirmationRequired ? "checked" : ""}> 仍需客户确认</label>
            <button class="primary" type="submit">保存客户节点</button>
          </form>
        ` : `
          <p>客户确认：${escapeHtml(task.customerDecision || "待确认")}</p>
          ${customerNeedsReinspection ? renderReinspectionFields(task, taskLines, false) : `<p>当前结论无需复检安排。</p>`}
        `)}
      </div>
    </section>
  `;
}

function workflowStepCard(step, title, owner, done, body) {
  return `
    <article class="workflow-card ${done ? "done" : "todo"}">
      <div class="workflow-card-head">
        <span class="badge">${done ? "已完成" : "待处理"}</span>
        <small>第${step}步 · ${escapeHtml(owner)}</small>
      </div>
      <h3>${escapeHtml(title)}</h3>
      ${body}
    </article>
  `;
}

function renderDetail(state, user, task) {
  if (!task) return renderForbidden("未找到任务");
  const qualityEditable = canUserManageQuality(user);
  const commercialEditable = canUserManageCommercial(user);
  const reminders = getTaskIncompleteReminders(task);
  return `
    <section class="page-head">
      <div><p class="eyebrow">任务详情</p><h1>${escapeHtml(task.renoldPo)}</h1></div>
      <button class="ghost" data-view="task-list">返回任务列表</button>
    </section>
    ${reminders.length ? `<section class="alert"><strong>资料待完善：</strong>${reminders.map(escapeHtml).join("、")}</section>` : ""}
    ${renderOperationalWorkflow(state, task, { qualityEditable, commercialEditable })}
    ${renderTaskMaterialSummary(state, task)}
    <section class="two-col">
      <div class="panel">
        <div class="panel-head"><h2>质量相关信息</h2><span>${qualityEditable ? "质量人员可编辑" : "只读"}</span></div>
        <form data-form="task-quality-update">
          <div class="form-grid">
            <label>检验日期<input name="actualInspectionDate" type="date" value="${escapeAttr(task.actualInspectionDate)}" ${qualityEditable ? "" : "disabled"}></label>
            <label>检验人员${select("inspectorId", state.inspectors.map((item) => ({ value: item.id, label: item.name })), task.inspectorId, !qualityEditable)}</label>
            <label>检验结论${select("result", state.settings.resultStatuses, task.result, !qualityEditable)}</label>
            <label>报告状态${select("reportStatus", state.settings.reportStatuses, task.reportStatus, !qualityEditable)}</label>
            <label>报告编号<input name="reportNo" value="${escapeAttr(task.reportNo)}" ${qualityEditable ? "" : "disabled"}></label>
            <label>发送 RENOLD 日期<input name="sentToRenoldDate" type="date" value="${escapeAttr(task.sentToRenoldDate)}" ${qualityEditable ? "" : "disabled"}></label>
          </div>
          <label>检验报告上传<textarea name="reportFiles" ${qualityEditable ? "" : "disabled"}>${escapeHtml(reportAttachmentText(task))}</textarea></label>
          <label>问题说明<textarea name="issueSummary" ${qualityEditable ? "" : "disabled"}>${escapeHtml(task.issueSummary || "")}</textarea></label>
          <label>更新记录<textarea name="note" ${qualityEditable ? "" : "disabled"}></textarea></label>
          ${qualityEditable ? `<button class="primary" type="submit">保存质量信息</button>` : ""}
        </form>
      </div>
      <div class="panel">
        <div class="panel-head"><h2>商务信息</h2><span>${commercialEditable ? "项目人员可编辑" : "只读"}</span></div>
        <form ${commercialEditable ? 'data-form="task-commercial-update"' : ""}>
          <div class="form-grid">
            <label>当前状态${select("status", state.settings.taskStatuses, task.status, !commercialEditable)}</label>
            <label>计划检验日期<input name="plannedInspectionDate" type="date" value="${escapeAttr(task.plannedInspectionDate)}" ${commercialEditable ? "" : "disabled"}></label>
            <label>客户期望交货时间<input name="customerExpectedDeliveryDate" type="date" value="${escapeAttr(task.customerExpectedDeliveryDate || "")}" ${commercialEditable ? "" : "disabled"}></label>
            <label>供应商确认出货时间<input name="supplierConfirmedShipDate" type="date" value="${escapeAttr(task.supplierConfirmedShipDate || "")}" ${commercialEditable ? "" : "disabled"}></label>
            <label>计费月份<input name="billingMonth" type="month" value="${escapeAttr(task.billingMonth)}" ${commercialEditable ? "" : "disabled"}></label>
            <label>计费状态${select("billingStatus", state.settings.billingStatuses, task.billingStatus, !commercialEditable)}</label>
            <label>发票号<input name="invoiceNo" value="${escapeAttr(task.invoiceNo)}" ${commercialEditable ? "" : "disabled"}></label>
            <label>收款日期<input name="paymentDate" type="date" value="${escapeAttr(task.paymentDate)}" ${commercialEditable ? "" : "disabled"}></label>
          </div>
          <label>商务备注<textarea name="financeNote" ${commercialEditable ? "" : "disabled"}>${escapeHtml(task.financeNote || "")}</textarea></label>
          <label>更新记录<textarea name="note" ${commercialEditable ? "" : "disabled"}></textarea></label>
          ${commercialEditable ? `<button class="primary" type="submit">保存商务信息</button>` : ""}
        </form>
      </div>
    </section>
    ${renderMaterialDocuments(state, task)}
  `;
}

function renderTaskMaterialSummary(state, task) {
  const lines = getTaskLines(state, task);
  const total = lines.reduce((sum, line) => sum + Number(line.lineAmount || Number(line.quantity || 0) * Number(line.supplierUnitPrice || 0)), 0);
  return `
    <section class="panel">
      <div class="panel-head"><h2>订单物料明细</h2><span>总价：${money(total)}</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>物料</th><th>零件号</th><th>客户图纸</th><th>供应商图纸</th><th>QCP</th><th>数量</th><th>单价</th><th>小计</th></tr></thead>
          <tbody>
            ${lines.map((line) => `<tr><td>${escapeHtml(line.productName || line.name)}</td><td>${escapeHtml(line.partNo)}</td><td>${escapeHtml(line.customerDrawingNo)}</td><td>${escapeHtml(line.supplierDrawingNo)}</td><td>${escapeHtml(line.qcpNo)}</td><td>${escapeHtml(line.quantity)}</td><td>${money(line.supplierUnitPrice)}</td><td>${money(line.lineAmount)}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderOperationalWorkflow(state, task, permissions = {}) {
  const { qualityEditable = false, commercialEditable = false } = permissions;
  const materialReady = getTaskLines(state, task).every((line) => line.customerDrawingNo && line.qcpNo);
  const bookingReady = Boolean(task.plannedInspectionDate && task.notifiedRenold);
  const inspectionDone = Boolean(task.actualInspectionDate && task.result && task.result !== "待客户确认");
  const reportDone = Boolean(task.reportNo && reportAttachmentText(task));
  const customerDone = Boolean(task.sentToRenoldDate && !task.renoldConfirmationRequired && task.customerDecision && task.customerDecision !== "待客户确认");
  return `
    <section class="panel" data-workflow-board>
      <div class="panel-head"><h2>流程推进</h2><span>按阶段推动，不再只是文字提醒</span></div>
      <div class="workflow-board">
        ${workflowCard({
          title: "订单录入",
          owner: "项目专员",
          done: Boolean(task.renoldPo && task.customerExpectedDeliveryDate && task.supplierConfirmedShipDate),
          body: commercialEditable ? `
            <form data-form="workflow-order-update" class="mini-form">
              <label>客户期望交货时间<input name="customerExpectedDeliveryDate" type="date" value="${escapeAttr(task.customerExpectedDeliveryDate || "")}"></label>
              <label>供应商确认出货时间<input name="supplierConfirmedShipDate" type="date" value="${escapeAttr(task.supplierConfirmedShipDate || "")}"></label>
              <button class="primary" type="submit">保存订单节点</button>
            </form>
          ` : `<p>客户期望交货时间：${escapeHtml(task.customerExpectedDeliveryDate || "待填写")}</p><p>供应商确认出货时间：${escapeHtml(task.supplierConfirmedShipDate || "待填写")}</p>`,
        })}
        ${workflowCard({
          title: "物料准备",
          owner: "质量人员",
          done: materialReady,
          body: `<p>图纸、QCP、报告模板从物料管理库带出。</p><button class="ghost" data-view="materials" type="button">打开物料库</button>`,
        })}
        ${workflowCard({
          title: "预约检验",
          owner: "质量人员",
          done: bookingReady,
          body: qualityEditable ? `
            <form data-form="workflow-quality-update" class="mini-form">
              <input type="hidden" name="workflowAction" value="booking">
              <label>计划检验日期<input name="plannedInspectionDate" type="date" value="${escapeAttr(task.plannedInspectionDate || "")}"></label>
              <label><input name="notifiedRenold" type="checkbox" ${task.notifiedRenold ? "checked" : ""}> 已提前通知 RENOLD</label>
              <button class="primary" type="submit">保存预约节点</button>
            </form>
          ` : `<p>计划检验日期：${escapeHtml(task.plannedInspectionDate || "待预约")}</p><p>${task.notifiedRenold ? "已通知 RENOLD" : "待通知 RENOLD"}</p>`,
        })}
        ${workflowCard({
          title: "现场检验",
          owner: "质量人员",
          done: inspectionDone,
          body: qualityEditable ? `
            <form data-form="workflow-quality-update" class="mini-form">
              <input type="hidden" name="workflowAction" value="inspection">
              <label>实际检验日期<input name="actualInspectionDate" type="date" value="${escapeAttr(task.actualInspectionDate || "")}"></label>
              <label>检验结论${select("result", state.settings.resultStatuses, task.result)}</label>
              <button class="primary" type="submit">保存检验节点</button>
            </form>
          ` : `<p>实际检验日期：${escapeHtml(task.actualInspectionDate || "待检验")}</p><p>结论：${escapeHtml(task.result || "待填写")}</p>`,
        })}
        ${workflowCard({
          title: "报告提交",
          owner: "质量人员",
          done: reportDone,
          body: qualityEditable ? `
            <form data-form="workflow-quality-update" class="mini-form">
              <input type="hidden" name="workflowAction" value="report">
              <label>报告编号<input name="reportNo" value="${escapeAttr(task.reportNo || "")}"></label>
              <label>检验报告上传<textarea name="reportFiles">${escapeHtml(reportAttachmentText(task))}</textarea></label>
              <button class="primary" type="submit">保存报告节点</button>
            </form>
          ` : `<p>报告编号：${escapeHtml(task.reportNo || "待填写")}</p><p>${reportAttachmentText(task) ? "报告已上传" : "报告待上传"}</p>`,
        })}
        ${workflowCard({
          title: "客户确认",
          owner: "项目专员",
          done: customerDone,
          body: commercialEditable ? `
            <form data-form="workflow-order-update" class="mini-form">
              <label>报告发送日期<input name="sentToRenoldDate" type="date" value="${escapeAttr(task.sentToRenoldDate || "")}"></label>
              <label>客户确认结果${select("customerDecision", ["待客户确认", "放行", "需要复检/返工"], task.customerDecision || "待客户确认", false, 'data-action="customer-decision-toggle"')}</label>
              <p class="muted ${task.customerDecision === "需要复检/返工" ? "is-hidden" : ""}" data-reinspection-hint>选择“需要复检/返工”后，将显示复检物料、复检日期和复检报告上传窗口。</p>
              <div class="${task.customerDecision === "需要复检/返工" ? "" : "is-hidden"}" data-reinspection-panel>${renderReinspectionFields(task, getTaskLines(state, task), true)}</div>
              <label><input name="renoldConfirmationRequired" type="checkbox" ${task.renoldConfirmationRequired ? "checked" : ""}> 仍需客户确认</label>
              <button class="primary" type="submit">保存客户节点</button>
            </form>
          ` : `<p>报告发送日期：${escapeHtml(task.sentToRenoldDate || "待发送")}</p><p>客户确认：${task.renoldConfirmationRequired ? "待确认" : escapeHtml(task.customerDecision || "待确认")}</p>`,
        })}
      </div>
    </section>
  `;
}

function workflowCard({ title, owner, done, body }) {
  return `
    <article class="workflow-card ${done ? "done" : "todo"}">
      <div class="workflow-card-head">
        <span class="badge">${done ? "已完成" : "待处理"}</span>
        <small>${escapeHtml(owner)}</small>
      </div>
      <h3>${escapeHtml(title)}</h3>
      ${body}
    </article>
  `;
}

function renderTaskWorkflow(state, task) {
  const supplier = supplierName(state, task.supplierId);
  const steps = [
    { role: "项目专员", title: "录入 RENOLD 订单", date: task.orderDate, detail: `PO ${task.renoldPo}` },
    { role: "项目专员", title: "同步客户交付要求", date: task.customerExpectedDeliveryDate, detail: "客户期望交货时间" },
    { role: "项目专员", title: "确认供应商出货计划", date: task.supplierConfirmedShipDate, detail: `${supplier || "供应商"} 初步确认出货时间` },
    { role: "质量人员", title: "完善物料与技术资料", date: task.updatedAt, detail: "图纸、QCP、报告模板从物料库带出" },
    { role: "质量人员", title: "预约并通知检验", date: task.plannedInspectionDate, detail: task.notifiedRenold ? "已通知 RENOLD" : "待检验前一周通知 RENOLD" },
    { role: "质量人员", title: "上门检验", date: task.actualInspectionDate, detail: task.result || "待检验结论" },
    { role: "质量人员", title: "完成检验报告", date: task.reportCompletedDate || task.sentToRenoldDate, detail: task.reportStatus || "未开始" },
    { role: "项目专员", title: "发送报告给客户", date: task.sentToRenoldDate, detail: task.sentEmailNote || "待发送 RENOLD" },
    { role: "客户 / 项目专员", title: "客户确认放行或复检", date: task.paymentDate || "", detail: task.renoldConfirmationRequired ? "待客户确认" : task.result || "待确认" },
  ];
  return `
    <section class="panel">
      <div class="panel-head"><h2>流程推进</h2><span>时间节点、责任人员、下一步动作</span></div>
      <div class="timeline">
        ${steps.map((step) => `
          <div class="timeline-item ${step.date ? "done" : "todo"}">
            <span class="badge">${escapeHtml(step.role)}</span>
            <strong>${escapeHtml(step.title)}</strong>
            <small>${escapeHtml(step.date || "待完成")}</small>
            <p>${escapeHtml(step.detail)}</p>
          </div>
        `).join("")}
      </div>
    </section>
  `;
}

function renderMaterialDocuments(state, task) {
  const lines = getTaskLines(state, task);
  return `
    <section class="panel">
      <div class="panel-head"><h2>图纸 / QCP / 报告模板</h2><span>从物料管理库自动带出</span></div>
      ${lines.map((line) => {
        const material = state.materials.find((item) => item.id === line.materialId);
        return `<div class="doc-group"><strong>${escapeHtml(line.partNo || line.productName)}</strong>${renderAttachmentList(material?.attachments)}</div>`;
      }).join("")}
    </section>
  `;
}

function renderMaterials(state, user, filters = {}) {
  const canEdit = canUserManageMaterials(user);
  const materials = state.materials;
  return `
    <section class="page-head">
      <div><p class="eyebrow">物料管理</p><h1>物料列表</h1></div>
      ${canEdit ? `<button class="primary" data-view="material-new">新增物料</button>` : ""}
    </section>
    ${canEdit ? "" : `<section class="alert">物料管理仅限质量人员维护，其他人员可查看技术资料。</section>`}
    <section class="panel">
      <div class="filter-row">
        <input name="materialQuery" data-action="material-filter" placeholder="搜索物料、供应商、零件号、图纸号" value="${escapeAttr(filters.materialQuery || "")}">
        <select name="materialSupplierId" data-action="material-filter"><option value="all">全部供应商</option>${state.suppliers.map((supplier) => `<option value="${escapeAttr(supplier.id)}" ${filters.materialSupplierId === supplier.id ? "selected" : ""}>${escapeHtml(supplier.name)}</option>`).join("")}</select>
        <select name="materialDrawingStatus" data-action="material-filter"><option value="all">全部图纸状态</option>${drawingStatusOptions().map((item) => `<option value="${item.value}" ${filters.materialDrawingStatus === item.value ? "selected" : ""}>${item.label}</option>`).join("")}</select>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>物料</th><th>零件号</th><th>客户图纸号</th><th>供应商图纸号</th><th>供应商</th><th>图纸状态</th><th>产品单价（人民币）</th><th>采购次数</th><th>操作</th></tr></thead>
          <tbody>${materials.map((material) => `
            <tr data-material-row data-search="${escapeAttr(searchText([material.name, material.partNo, material.drawingNo, material.customerDrawingNo, material.supplierDrawingNo, supplierName(state, material.supplierId)]))}" data-supplier-id="${escapeAttr(material.supplierId)}" data-drawing-status="${escapeAttr(material.drawingStatus)}">
              <td>${escapeHtml(material.name)}</td><td>${escapeHtml(material.partNo)}</td><td>${escapeHtml(material.customerDrawingNo || "-")}</td><td>${escapeHtml(material.supplierDrawingNo || "-")}</td><td>${escapeHtml(supplierName(state, material.supplierId))}</td><td>${escapeHtml(drawingStatusLabel(material.drawingStatus))}</td><td>${money(material.supplierUnitPrice)}</td><td>${purchaseCount(state, material.id)}</td><td><button class="ghost" data-view="material-detail" data-material-id="${escapeAttr(material.id)}">打开</button></td>
            </tr>`).join("")}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderMaterialNew(state) {
  return `
    <section class="page-head"><div><p class="eyebrow">物料管理</p><h1>新增物料</h1></div><button class="ghost" data-view="materials">返回物料列表</button></section>
    <form class="panel stack-form" data-form="create-material">
      ${materialFields(state)}
      <button class="primary" type="submit">保存物料</button>
    </form>
  `;
}

function renderMaterialDetail(state, user, filters = {}) {
  const material = state.materials.find((item) => item.id === filters.selectedMaterialId) || state.materials[0];
  const canEdit = canUserManageMaterials(user);
  return `
    <section class="page-head">
      <div><p class="eyebrow">物料详情</p><h1>${escapeHtml(material?.name || "物料")}</h1></div>
      <div class="actions-row">
        ${canEdit ? `<button class="primary" data-view="material-edit" data-material-id="${escapeAttr(material?.id || "")}">修改物料</button>` : ""}
        ${canEdit ? `<button class="ghost" data-view="material-drawing-change" data-material-id="${escapeAttr(material?.id || "")}">图纸变更</button>` : ""}
        <button class="ghost" data-view="materials">返回物料列表</button>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>技术信息</h2><span>${escapeHtml(drawingStatusLabel(material?.drawingStatus))}</span></div>
      <div class="material-summary">
        <div><span>物料名称</span><strong>${escapeHtml(material?.name || "-")}</strong></div>
        <div><span>零件号</span><strong>${escapeHtml(material?.partNo || "-")}</strong></div>
        <div><span>客户图纸号</span><strong>${drawingNumberWithUsage(material, "customer")}</strong></div>
        <div><span>供应商图纸号</span><strong>${drawingNumberWithUsage(material, "supplier")}</strong></div>
        <div><span>供应商</span><strong>${escapeHtml(supplierName(state, material?.supplierId))}</strong></div>
        <div><span>QCP 编号</span><strong>${escapeHtml(material?.qcpNo || "-")}</strong></div>
        <div><span>产品单价（人民币）</span><strong>${money(material?.supplierUnitPrice)}</strong></div>
        <div><span>采购次数</span><strong>${purchaseCount(state, material?.id)}</strong></div>
      </div>
    </section>
    <section class="panel"><div class="panel-head"><h2>图纸 / QCP / 报告模板</h2><span>点击文件名可打开</span></div>${renderAttachmentList(material?.attachments)}</section>
    <section class="panel"><div class="panel-head"><h2>图纸变更记录</h2><span>${(material?.drawingChanges || []).length} 条</span></div>${renderDrawingChangeList(material)}</section>
    <section class="panel"><div class="panel-head"><h2>操作记录</h2><span>自动记录新增和修改</span></div>${renderMaterialActivity(material)}</section>
  `;
}

function renderMaterialEdit(state, filters = {}) {
  const material = state.materials.find((item) => item.id === filters.selectedMaterialId) || state.materials[0];
  return `
    <section class="page-head">
      <div><p class="eyebrow">物料管理</p><h1>修改物料</h1><p class="muted">${escapeHtml(material?.partNo || "")}</p></div>
      <button class="ghost" data-view="material-detail" data-material-id="${escapeAttr(material?.id || "")}">返回物料详情</button>
    </section>
    <form class="panel stack-form" data-form="material-update">${materialFields(state, material)}<button class="primary" type="submit">保存修改</button></form>
  `;
}

function renderMaterialDrawingChange(state, filters = {}) {
  const material = state.materials.find((item) => item.id === filters.selectedMaterialId) || state.materials[0];
  return `
    <section class="page-head">
      <div><p class="eyebrow">物料管理</p><h1>图纸版本变更</h1><p class="muted">${escapeHtml(material?.partNo || "")}</p></div>
      <button class="ghost" data-view="material-detail" data-material-id="${escapeAttr(material?.id || "")}">返回物料详情</button>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>当前最新图纸</h2><span>${escapeHtml(drawingStatusLabel(material?.drawingStatus))}</span></div>
      <div class="material-summary">
        <div><span>客户图纸号</span><strong>${drawingNumberWithUsage(material, "customer")}</strong></div>
        <div><span>供应商图纸号</span><strong>${drawingNumberWithUsage(material, "supplier")}</strong></div>
        <div><span>QCP 编号</span><strong>${escapeHtml(material?.qcpNo || "-")}</strong></div>
      </div>
    </section>
    <form class="panel stack-form" data-form="material-change">${drawingChangeFields(material)}<button class="primary" type="submit">保存图纸变更</button></form>
  `;
}

function renderDrawingChangeList(material = {}) {
  const changes = material.drawingChanges || [];
  if (!changes.length) return `<p class="muted">暂无图纸变更记录</p>`;
  return `<div class="record-list">${changes.map((item) => `<div class="record-item"><span>${escapeHtml(item.changeDate || "")}</span><span>${escapeHtml(drawingTargetLabel(item.drawingTarget))}</span><span>${escapeHtml(drawingUsageLabel(item.drawingUsage))}</span><span>${escapeHtml(item.changeType || "")}</span><span>${escapeHtml(item.oldDrawingNo || "-")} -> ${escapeHtml(item.newDrawingNo || "-")}</span><span>${escapeHtml(item.confirmationStatus || "")}</span></div>`).join("")}</div>`;
}

function renderMaterialActivity(material = {}) {
  const activity = material.activity || [];
  if (!activity.length) return `<p class="muted">暂无操作记录</p>`;
  return `<div class="record-list">${activity.map((item) => `<div class="record-item"><span>${escapeHtml(item.at || "")}</span><span>${escapeHtml(item.userName || "")}</span><span>${escapeHtml(item.type || "")}</span><span>${escapeHtml(item.summary || "")}</span></div>`).join("")}</div>`;
}

function materialFields(state, material = {}) {
  return `
    <input name="materialId" type="hidden" value="${escapeAttr(material.id || "")}">
    <div class="form-grid">
      <label>物料名称<input name="name" value="${escapeAttr(material.name || "")}"></label>
      <label>零件号<input name="partNo" value="${escapeAttr(material.partNo || "")}"></label>
      <label>客户图纸号<input name="customerDrawingNo" value="${escapeAttr(material.customerDrawingNo || "")}"></label>
      <label>供应商图纸号<input name="supplierDrawingNo" value="${escapeAttr(material.supplierDrawingNo || "")}"></label>
      <fieldset class="drawing-usage-field">
        <legend>执行图纸</legend>
        <label class="radio-line"><input type="radio" name="drawingExecutionTarget" value="customer" ${drawingExecutionTarget(material) === "customer" ? "checked" : ""}>客户图纸作为执行图纸</label>
        <label class="radio-line"><input type="radio" name="drawingExecutionTarget" value="supplier" ${drawingExecutionTarget(material) === "supplier" ? "checked" : ""}>供应商图纸作为执行图纸</label>
      </fieldset>
      <label>供应商${select("supplierId", state.suppliers.map((item) => ({ value: item.id, label: item.name })), material.supplierId || "")}</label>
      <label>QCP 编号<input name="qcpNo" value="${escapeAttr(material.qcpNo || "")}"></label>
      <label>图纸状态${select("drawingStatus", drawingStatusOptions(), material.drawingStatus || "customer")}</label>
      <label>产品单价（人民币）<input name="supplierUnitPrice" type="number" min="0" step="0.01" value="${escapeAttr(material.supplierUnitPrice || 0)}"></label>
      <input name="currency" type="hidden" value="CNY">
    </div>
    ${materialFileDrop("客户图纸文件", "customerDrawingFiles", material.attachments?.customerDrawings)}
    ${materialFileDrop("供应商图纸文件", "supplierDrawingFiles", material.attachments?.supplierDrawings)}
    ${materialFileDrop("QCP 文件", "qcpFiles", material.attachments?.qcpFiles)}
    ${materialFileDrop("需要提交的检验报告模板文件", "reportTemplateFiles", material.attachments?.reportTemplates)}
    <label>备注<textarea name="note">${escapeHtml(material.note || "")}</textarea></label>
  `;
}

function materialFileDrop(labelText, name, files = []) {
  const value = attachmentText(files);
  const count = value ? value.split("\n").filter(Boolean).length : 0;
  return `
    <div class="material-file-field" data-file-field>
      <div class="file-field-head"><strong>${escapeHtml(labelText)}</strong><span data-file-count>${count ? `${count} 个文件` : "未上传"}</span></div>
      <label class="file-drop">
        <input name="${escapeAttr(name)}Upload" type="file" multiple data-action="material-file-upload" data-target-field="${escapeAttr(name)}">
        <span>拖拽或选择文件</span>
        <small>支持 PDF、图片、Word、Excel；文件名会自动写入附件清单</small>
      </label>
      <textarea name="${escapeAttr(name)}" data-file-list placeholder="也可以粘贴网盘链接或文件名，每行一个">${escapeHtml(value)}</textarea>
    </div>
  `;
}

function drawingChangeFields(material = {}) {
  return `
    <input name="materialId" type="hidden" value="${escapeAttr(material.id || "")}">
    <div class="form-grid">
      <label>变更日期<input name="changeDate" type="date"></label>
      <label>变更类型<input name="changeType" placeholder="客户新版 / 供应商版确认 / 供应商新版"></label>
      <label>替换图纸类型${select("drawingTarget", [
        { value: "customer", label: "客户图纸" },
        { value: "supplier", label: "供应商图纸" },
      ], preferredDrawingTarget(material))}</label>
      <label>变更后用途${select("drawingUsage", [
        { value: "execution", label: "作为执行图纸" },
        { value: "reference", label: "作为参考图纸" },
      ], "reference")}</label>
      <label>旧图纸号<input name="oldDrawingNo" value="${escapeAttr(currentDrawingNo(material))}"></label>
      <label>新图纸号<input name="newDrawingNo"></label>
      <label>确认状态<input name="confirmationStatus"></label>
      <label>确认来源<input name="confirmedBy"></label>
    </div>
    ${materialFileDrop("变更后图纸文件", "attachmentFiles", [])}
    <label>备注<textarea name="note"></textarea></label>
  `;
}

function renderBilling(state) {
  const billable = state.tasks.filter((task) => task.billingStatus !== "未计费");
  const total = billable.reduce((sum, task) => sum + taskTotal(task), 0);
  return `
    <section class="page-head"><div><p class="eyebrow">月度计费</p><h1>人民币账单</h1></div><strong>${money(total)}</strong></section>
    <section class="panel"><div class="table-wrap"><table><thead><tr><th>PO</th><th>供应商</th><th>状态</th><th>金额</th></tr></thead><tbody>${billable.map((task) => `<tr><td>${escapeHtml(task.renoldPo)}</td><td>${escapeHtml(supplierName(state, task.supplierId))}</td><td>${escapeHtml(task.billingStatus)}</td><td>${money(taskTotal(task))}</td></tr>`).join("")}</tbody></table></div></section>
  `;
}

function renderStats(state, filters = {}, stats) {
  const currentStats = stats || { monthly: { month: filters.statsMonth || "2026-06", total: 0, statusCounts: {}, resultCounts: {}, suppliers: [] }, supplierYear: { supplierName: "", year: filters.statsYear || "2026", total: 0, resultCounts: {}, issueRate: 0, reinspectionRate: 0, latestInspectionDate: "", openTasks: 0, commonIssues: [] } };
  return `
    <section class="page-head"><div><p class="eyebrow">统计分析</p><h1>检验统计</h1></div></section>
    <section class="panel">
      <div class="filter-row">
        <input name="statsMonth" type="month" value="${escapeAttr(currentStats.monthly.month)}">
        <select name="statsSupplierId">${state.suppliers.map((supplier) => `<option value="${escapeAttr(supplier.id)}" ${filters.statsSupplierId === supplier.id ? "selected" : ""}>${escapeHtml(supplier.name)}</option>`).join("")}</select>
        <input name="statsYear" type="number" value="${escapeAttr(currentStats.supplierYear.year || new Date().getFullYear())}">
      </div>
      <div class="metric-grid">
        ${metric("本月检验数量", currentStats.monthly.total)}
        ${metric("年度检验数量", currentStats.supplierYear.total)}
        ${metric("未关闭任务", currentStats.supplierYear.openTasks)}
        ${metric("复检比例", `${Math.round((currentStats.supplierYear.reinspectionRate || 0) * 100)}%`)}
      </div>
      <h2>本月检验供应商</h2>
      <div class="table-wrap"><table><thead><tr><th>供应商</th><th>检验次数</th></tr></thead><tbody>${currentStats.monthly.suppliers.map((row) => `<tr><td>${escapeHtml(row.supplierName)}</td><td>${row.count}</td></tr>`).join("")}</tbody></table></div>
    </section>
  `;
}

function renderSettings(state, user) {
  const admin = user.role === "admin";
  return `
    <section class="page-head"><div><p class="eyebrow">基础资料</p><h1>基础资料</h1></div></section>
    <section class="panel"><div class="panel-head"><h2>供应商信息</h2><span>${admin ? "管理员可修改，其他人可新增" : "仅管理员可修改供应商信息"}</span></div>${masterSupplierForm(state, admin)}</section>
    ${admin ? `<section class="panel"><div class="panel-head"><h2>检验人员信息</h2><span>仅管理员可编辑</span></div>${masterInspectorForm(state)}</section>
    <section class="panel"><div class="panel-head"><h2>人员账号</h2><span>仅管理员可见和编辑</span></div>${masterUserForm(state)}</section>` : ""}
  `;
}

function masterSupplierForm(state, admin) {
  return `<form data-form="supplier-save" class="stack-form"><div class="form-grid"><input name="id" type="hidden"><label>供应商名称<input name="name"></label><label>地区<input name="region"></label><label>联系人<input name="contact"></label><label>电话<input name="phone"></label><label>电子邮箱地址<input name="email"></label><label>地址<input name="address"></label></div><button class="primary" type="submit">新增供应商</button></form>${admin ? recordList(state.suppliers, ["name", "contact", "email"]) : ""}`;
}

function masterInspectorForm(state) {
  return `<form data-form="inspector-save" class="stack-form"><div class="form-grid"><input name="id" type="hidden"><label>姓名<input name="name"></label><label>人员岗位<input name="position"></label><label>电子邮箱地址<input name="email"></label><label>手机号码<input name="mobile"></label><label>关联账号${select("userId", [{ value: "", label: "未关联" }, ...state.users.map((item) => ({ value: item.id, label: item.name }))], "")}</label></div><button class="primary" type="submit">保存检验人员</button></form>${recordList(state.inspectors, ["name", "position", "email", "mobile"])}`;
}

function masterUserForm(state) {
  return `<form data-form="user-save" class="stack-form"><div class="form-grid"><input name="id" type="hidden"><label>邮箱账号<input name="username"></label><label>姓名<input name="name"></label><label>岗位<input name="title"></label><label>角色${select("role", roles.map((item) => ({ value: item.id, label: item.label })), "coordinator")}</label><label>密码设置<input name="password" type="password" value="123456"></label></div><button class="primary" type="submit">保存账号</button></form>${recordList(state.users, ["username", "name", "title", "role"])}`;
}

function renderMaterialReadOnlyNotice() {
  return `<section class="alert">物料管理仅限质量人员维护，其他人员可查看技术资料。</section>`;
}

function renderForbidden(message) {
  return `<section class="alert">${escapeHtml(message)}</section>`;
}

function filterMaterials(state, filters) {
  const query = normalize(filters.materialQuery);
  return state.materials.filter((material) => {
    const matchesQuery = !query || searchText([material.name, material.partNo, material.drawingNo, material.customerDrawingNo, material.supplierDrawingNo, supplierName(state, material.supplierId)]).includes(query);
    const matchesSupplier = !filters.materialSupplierId || filters.materialSupplierId === "all" || material.supplierId === filters.materialSupplierId;
    const matchesStatus = !filters.materialDrawingStatus || filters.materialDrawingStatus === "all" || material.drawingStatus === filters.materialDrawingStatus;
    return matchesQuery && matchesSupplier && matchesStatus;
  });
}

function filterTaskPickerMaterials(state, filters) {
  const query = normalize(filters.taskMaterialQuery);
  const supplierId = filters.taskMaterialSupplierId || "all";
  return state.materials.filter((material) => {
    const matchesQuery = !query || searchText([material.name, material.partNo, material.drawingNo, material.customerDrawingNo, material.supplierDrawingNo, supplierName(state, material.supplierId)]).includes(query);
    const matchesSupplier = supplierId === "all" || material.supplierId === supplierId;
    return matchesQuery && matchesSupplier;
  });
}

function filterTasks(state, filters) {
  const query = normalize(filters.taskQuery);
  const supplierId = filters.taskSupplierId || "all";
  const status = filters.taskStatus || "active";
  const month = filters.taskMonth || "";
  return state.tasks.filter((task) => {
    const archived = task.status === "已收款关闭" || task.billingStatus === "已收款";
    const matchesArchive = status === "all" || (status === "archived" ? archived : !archived);
    const matchesSupplier = supplierId === "all" || task.supplierId === supplierId;
    const matchesQuery = !query || taskSearchText(state, task).includes(query);
    const taskDate = task.plannedInspectionDate || task.orderDate || "";
    const matchesMonth = !month || taskDate.startsWith(month);
    return matchesArchive && matchesSupplier && matchesQuery && matchesMonth;
  });
}

function taskSearchText(state, task) {
  return searchText([task.renoldPo, supplierName(state, task.supplierId), task.productName, task.partNo, task.drawingNo, ...(task.materialLines || []).flatMap((line) => [line.partNo, line.customerDrawingNo, line.supplierDrawingNo, line.productName])]);
}

function getTaskIncompleteReminders(task) {
  const reminders = [];
  if (!task.actualInspectionDate) reminders.push("检验日期未填写");
  if (!task.reportNo) reminders.push("报告编号未填写");
  if (!task.sentToRenoldDate && task.reportStatus !== "已发送") reminders.push("报告尚未发送 RENOLD");
  if (!task.billingMonth) reminders.push("计费月份未填写");
  if (["已计费", "已收款"].includes(task.billingStatus) && !task.invoiceNo) reminders.push("发票号未填写");
  return reminders;
}

function getTaskLines(state, task) {
  if (Array.isArray(task.materialLines) && task.materialLines.length) return task.materialLines;
  const material = state.materials.find((item) => item.id === task.materialId);
  return [{ materialId: task.materialId, productName: task.productName, partNo: task.partNo, drawingNo: task.drawingNo, customerDrawingNo: material?.customerDrawingNo || task.drawingNo, supplierDrawingNo: material?.supplierDrawingNo || "", qcpNo: material?.qcpNo || "", quantity: task.quantity, supplierUnitPrice: material?.supplierUnitPrice || 0, lineAmount: Number(task.quantity || 0) * Number(material?.supplierUnitPrice || 0) }];
}

function isAfterDate(dateValue, compareValue) {
  if (!dateValue || !compareValue) return false;
  return new Date(`${dateValue}T00:00:00`).getTime() > new Date(`${compareValue}T00:00:00`).getTime();
}

function renderAttachmentList(attachments = {}) {
  const groups = [
    ["客户图纸", attachments.customerDrawings],
    ["供应商图纸", attachments.supplierDrawings],
    ["QCP", attachments.qcpFiles],
    ["报告模板", attachments.reportTemplates],
    ["其他附件", attachments.otherFiles],
  ];
  return `
    <div class="attachment-grid">
      ${groups.map(([label, files]) => `
        <div class="attachment-card">
          <div class="attachment-card-head">
            <strong>${escapeHtml(label)}</strong>
            <span>${(files || []).length ? `${files.length} 个文件` : "暂无"}</span>
          </div>
          ${(files || []).length ? `<div class="file-chip-list">${files.map((file) => `
            <a class="file-chip" href="${escapeAttr(file.url)}" target="_blank" rel="noreferrer">
              <span class="file-icon">${escapeHtml(fileIcon(file.name || file.url))}</span>
              <span class="file-name">${escapeHtml(file.name)}</span>
              <span class="file-open">打开</span>
            </a>
          `).join("")}</div>` : `<div class="empty-file">暂无文件</div>`}
        </div>
      `).join("")}
    </div>
  `;
}

function fileIcon(name = "") {
  const ext = String(name).split(".").pop()?.toLowerCase();
  if (["pdf"].includes(ext)) return "PDF";
  if (["doc", "docx"].includes(ext)) return "DOC";
  if (["xls", "xlsx", "csv"].includes(ext)) return "XLS";
  if (["jpg", "jpeg", "png", "webp"].includes(ext)) return "IMG";
  return "FILE";
}

function attachmentText(files = []) {
  return (files || []).map((file) => file.url || file.name).join("\n");
}

function reportAttachmentText(task) {
  return (task.documents || [])
    .filter((doc) => doc.type === "完整检验报告")
    .map((doc) => doc.url || doc.name)
    .filter(Boolean)
    .join("\n");
}

function purchaseCount(state, materialId) {
  return state.tasks.filter((task) => (task.materialLines || []).some((line) => line.materialId === materialId) || task.materialId === materialId).length;
}

function taskTotal(task) {
  return (task.materialLines || []).reduce((sum, line) => sum + Number(line.lineAmount || Number(line.quantity || 0) * Number(line.supplierUnitPrice || 0)), 0);
}

function supplierName(state, supplierId) {
  return state.suppliers.find((item) => item.id === supplierId)?.name || supplierId || "";
}

function preferredDrawingTarget(material = {}) {
  return drawingExecutionTarget(material);
}

function currentDrawingNo(material = {}) {
  return preferredDrawingTarget(material) === "supplier"
    ? material.supplierDrawingNo || material.customerDrawingNo || ""
    : material.customerDrawingNo || material.supplierDrawingNo || "";
}

function drawingPairLabel(material = {}) {
  return [
    material.customerDrawingNo ? `客户:${material.customerDrawingNo}` : "",
    material.supplierDrawingNo ? `供应商:${material.supplierDrawingNo}` : "",
  ].filter(Boolean).join(" / ") || "-";
}

function drawingExecutionTarget(material = {}) {
  if (material.drawingExecutionTarget === "supplier") return "supplier";
  if (material.drawingExecutionTarget === "customer") return "customer";
  if (material.supplierDrawingNo && !material.customerDrawingNo) return "supplier";
  return "customer";
}

function drawingNumberWithUsage(material = {}, target) {
  const value = target === "supplier" ? material?.supplierDrawingNo : material?.customerDrawingNo;
  const isExecution = drawingExecutionTarget(material) === target;
  return `${escapeHtml(value || "-")} <span class="drawing-use-tag ${isExecution ? "execution" : "reference"}">${isExecution ? "执行图纸" : "参考图纸"}</span>`;
}

function drawingStatusOptions() {
  return [
    { value: "customer", label: "按客户图纸" },
    { value: "supplier_pending", label: "按供应商图纸，待 RENOLD 确认" },
    { value: "supplier_confirmed", label: "按供应商图纸，已确认" },
  ];
}

function drawingStatusLabel(value) {
  return drawingStatusOptions().find((item) => item.value === value)?.label || value || "未设置";
}

function drawingTargetLabel(value) {
  return { customer: "客户图纸", supplier: "供应商图纸" }[value] || "客户图纸";
}

function drawingUsageLabel(value) {
  return value === "execution" ? "执行图纸" : "参考图纸";
}

function recordList(items, keys) {
  return `<div class="record-list">${items.map((item) => `<div class="record-item">${keys.map((key) => `<span>${escapeHtml(item[key] || "")}</span>`).join("")}</div>`).join("")}</div>`;
}

function metric(labelText, value, tone = "") {
  return `<div class="metric ${tone}"><span>${escapeHtml(labelText)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

function badge(value) {
  return `<span class="badge">${escapeHtml(value)}</span>`;
}

function select(name, options, selected = "", disabled = false, attrs = "") {
  const normalized = options.map((option) => typeof option === "string" ? { value: option, label: option } : option);
  return `<select name="${escapeAttr(name)}" ${disabled ? "disabled" : ""} ${attrs}>${normalized.map((option) => `<option value="${escapeAttr(option.value)}" ${String(option.value) === String(selected) ? "selected" : ""} ${option.disabled ? "disabled" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select>`;
}

function navButton(id, text, view) {
  const active = view === id || (id === "task-list" && ["tasks", "task-list", "task-new", "detail"].includes(view));
  return `<button class="${active ? "active" : ""}" data-view="${escapeAttr(id)}">${escapeHtml(text)}</button>`;
}

function money(value) {
  return `¥${Number(value || 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
}

function searchText(values) {
  return normalize(values.filter(Boolean).join(" "));
}

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value);
}
