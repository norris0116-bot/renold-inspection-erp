import { renderLogin, renderShell } from "./ui.js";
import {
  authenticate,
  clearSession,
  createMasterData,
  createMaterial,
  createTask,
  getSession,
  loadState,
  loadStats,
  resetDemoData,
  setSession,
  updateMasterData,
  updateMaterial,
  updateTask,
} from "./store.js";

const app = document.querySelector("#app");
let state = { users: [], customers: [], suppliers: [], inspectors: [], settings: {}, tasks: [], materials: [] };
let stats = null;
let currentUser = null;
let authToken = "";
let currentView = "dashboard";
let selectedTaskId = "";
let filters = {
  status: "all",
  materialQuery: "",
  materialSupplierId: "all",
  materialDrawingStatus: "all",
  taskQuery: "",
  taskSupplierId: "all",
  taskStatus: "active",
  taskMonth: "",
  taskMaterialQuery: "",
  taskMaterialSupplierId: "all",
  selectedMaterialId: "",
  statsMonth: "2026-06",
  statsSupplierId: "S-SHINELINK",
  statsYear: 2026,
};

boot();

async function boot() {
  const session = getSession();
  currentUser = session?.user || null;
  authToken = session?.token || "";
  if (!currentUser || !authToken) {
    renderLogin(app);
    return;
  }
  try {
    await refreshState();
    render();
  } catch (error) {
    clearSession();
    currentUser = null;
    authToken = "";
    renderLogin(app, error.message);
  }
}

async function refreshState() {
  state = await loadState(authToken);
  selectedTaskId ||= state.tasks[0]?.id || "";
  filters.selectedMaterialId ||= state.materials[0]?.id || "";
  filters.statsSupplierId ||= state.suppliers[0]?.id || "";
  stats = await loadStats(authToken, filters.statsMonth, filters.statsSupplierId, filters.statsYear);
}

function render() {
  renderShell(app, state, currentUser, currentView, selectedTaskId, filters, stats);
  if (currentView === "materials") applyMaterialFilters();
  if (currentView === "task-list" || currentView === "tasks") applyTaskFilters();
  if (currentView === "task-new") applyTaskMaterialFilters();
}

app.addEventListener("submit", async (event) => {
  const form = event.target.closest("form");
  if (!form) return;
  event.preventDefault();

  try {
    if (form.dataset.form === "login") {
      const formData = new FormData(form);
      const login = await authenticate(String(formData.get("username")).trim(), String(formData.get("password")).trim());
      currentUser = login.user;
      authToken = login.token;
      setSession(login.token, login.user);
      await refreshState();
      currentView = "dashboard";
      render();
      return;
    }

    if (form.dataset.form === "create-task") {
      const formData = new FormData(form);
      const selectedMaterialIds = formData.getAll("materialId").map(String);
      const materialLines = state.materials
        .filter((material) => selectedMaterialIds.includes(material.id))
        .map((material) => ({
          materialId: material.id,
          quantity: Number(formData.get(`quantity-${material.id}`) || 1),
          supplierUnitPrice: Number(formData.get(`price-${material.id}`) || material.supplierUnitPrice || 0),
          currency: "CNY",
        }));
      const result = await createTask(authToken, {
        renoldPo: String(formData.get("renoldPo")).trim(),
        supplierId: String(formData.get("supplierId")).trim(),
        materialLines,
        orderDate: String(formData.get("orderDate") || "").trim(),
        customerExpectedDeliveryDate: String(formData.get("customerExpectedDeliveryDate") || "").trim(),
      });
      await refreshState();
      selectedTaskId = result.task.id;
      currentView = "detail";
      render();
      return;
    }

    if (form.dataset.form === "create-material") {
      const result = await createMaterial(authToken, materialPayload(new FormData(form)));
      await refreshState();
      filters.selectedMaterialId = result.material.id;
      currentView = "material-detail";
      render();
      return;
    }

    if (form.dataset.form === "material-update") {
      const formData = new FormData(form);
      const materialId = String(formData.get("materialId")).trim();
      await updateMaterial(authToken, materialId, materialPayload(formData));
      await refreshState();
      filters.selectedMaterialId = materialId;
      currentView = "material-detail";
      render();
      return;
    }

    if (form.dataset.form === "material-change") {
      const formData = new FormData(form);
      const materialId = String(formData.get("materialId")).trim();
      await updateMaterial(authToken, materialId, {
        drawingChange: {
          changeDate: String(formData.get("changeDate")).trim(),
          changeType: String(formData.get("changeType")).trim(),
          drawingTarget: String(formData.get("drawingTarget") || "customer").trim(),
          drawingUsage: String(formData.get("drawingUsage") || "reference").trim(),
          oldDrawingNo: String(formData.get("oldDrawingNo")).trim(),
          newDrawingNo: String(formData.get("newDrawingNo")).trim(),
          confirmationStatus: String(formData.get("confirmationStatus")).trim(),
          confirmedBy: String(formData.get("confirmedBy")).trim(),
          attachmentFiles: String(formData.get("attachmentFiles") || "").trim(),
          note: String(formData.get("note") || "").trim(),
        },
      });
      await refreshState();
      filters.selectedMaterialId = materialId;
      currentView = "material-detail";
      render();
      return;
    }

    if (form.dataset.form === "workflow-order-update") {
      const formData = new FormData(form);
      const payload = { note: "更新流程节点" };
      if (formData.has("customerExpectedDeliveryDate")) payload.customerExpectedDeliveryDate = String(formData.get("customerExpectedDeliveryDate") || "");
      if (formData.has("supplierConfirmedShipDate")) payload.supplierConfirmedShipDate = String(formData.get("supplierConfirmedShipDate") || "");
      if (formData.has("sentToRenoldDate")) payload.sentToRenoldDate = String(formData.get("sentToRenoldDate") || "");
      if (formData.has("customerDecision")) payload.customerDecision = String(formData.get("customerDecision") || "");
      if (formData.has("reinspectionPlannedDate")) payload.reinspectionPlannedDate = String(formData.get("reinspectionPlannedDate") || "");
      if (formData.has("reinspectionNote")) payload.reinspectionNote = String(formData.get("reinspectionNote") || "");
      if (formData.has("reinspectionMaterialId")) payload.reinspectionMaterialIds = formData.getAll("reinspectionMaterialId").map(String);
      if (form.querySelector('[name^="reinspectionReportFile-"]')) payload.reinspectionReports = collectReinspectionReports(state.tasks.find((item) => item.id === selectedTaskId), formData);
      if (form.querySelector('[name="renoldConfirmationRequired"]')) payload.renoldConfirmationRequired = formData.has("renoldConfirmationRequired");
      await updateTask(authToken, selectedTaskId, payload);
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "workflow-quality-update") {
      const formData = new FormData(form);
      const task = state.tasks.find((item) => item.id === selectedTaskId);
      const action = String(formData.get("workflowAction") || "");
      const payload = { note: "更新流程节点" };
      if (action === "booking") {
        payload.plannedInspectionDate = String(formData.get("plannedInspectionDate") || "");
        payload.notifiedRenold = formData.has("notifiedRenold");
        payload.status = payload.notifiedRenold ? "待检验" : "已预约";
      }
      if (action === "inspection") {
        payload.actualInspectionDate = String(formData.get("actualInspectionDate") || "");
        if (formData.has("issueSummary")) payload.issueSummary = String(formData.get("issueSummary") || "");
        payload.status = "检验完成待报告";
      }
      if (action === "report") {
        payload.reportNo = String(formData.get("reportNo") || "");
        payload.reportStatus = "已上传";
        payload.materialReports = collectMaterialReports(task, formData);
        payload.documents = mergeReportDocuments(task, String(formData.get("reportFiles") || ""));
        payload.status = "报告待发送";
      }
      await updateTask(authToken, selectedTaskId, payload);
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "order-version-update") {
      const formData = new FormData(form);
      await updateTask(authToken, selectedTaskId, {
        orderVersion: String(formData.get("orderVersion") || "").trim(),
        orderVersionNote: String(formData.get("orderVersionNote") || "").trim(),
        note: "更新订单版本",
      });
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "order-summary-update") {
      const formData = new FormData(form);
      await updateTask(authToken, selectedTaskId, {
        orderDate: String(formData.get("orderDate") || "").trim(),
        customerExpectedDeliveryDate: String(formData.get("customerExpectedDeliveryDate") || "").trim(),
        supplierConfirmedShipDate: String(formData.get("supplierConfirmedShipDate") || "").trim(),
        orderVersionNote: String(formData.get("orderVersionNote") || "").trim(),
        note: "更新订单物料明细",
      });
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "order-lines-update") {
      const formData = new FormData(form);
      const task = state.tasks.find((item) => item.id === selectedTaskId);
      await updateTask(authToken, selectedTaskId, {
        materialLines: collectOrderMaterialLines(task, formData),
        orderVersionNote: String(formData.get("orderVersionNote") || "").trim(),
        note: "更新订单物料明细",
      });
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "task-quality-update") {
      const formData = new FormData(form);
      const task = state.tasks.find((item) => item.id === selectedTaskId);
      await updateTask(authToken, selectedTaskId, {
        actualInspectionDate: String(formData.get("actualInspectionDate")),
        inspectorId: String(formData.get("inspectorId")),
        result: String(formData.get("result")),
        reportNo: String(formData.get("reportNo")),
        reportStatus: String(formData.get("reportStatus")),
        sentToRenoldDate: String(formData.get("sentToRenoldDate")),
        materialReports: collectMaterialReports(task, formData),
        documents: mergeReportDocuments(task, String(formData.get("reportFiles") || "")),
        note: String(formData.get("note") || "").trim(),
      });
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "task-commercial-update") {
      const formData = new FormData(form);
      await updateTask(authToken, selectedTaskId, {
        status: String(formData.get("status")),
        plannedInspectionDate: String(formData.get("plannedInspectionDate")),
        customerExpectedDeliveryDate: String(formData.get("customerExpectedDeliveryDate") || ""),
        supplierConfirmedShipDate: String(formData.get("supplierConfirmedShipDate") || ""),
        billingMonth: String(formData.get("billingMonth")),
        billingStatus: String(formData.get("billingStatus")),
        invoiceNo: String(formData.get("invoiceNo")),
        paymentDate: String(formData.get("paymentDate")),
        financeNote: String(formData.get("financeNote")),
        note: String(formData.get("note") || "").trim(),
      });
      await refreshState();
      render();
      return;
    }

    if (form.dataset.form === "stats-filter") {
      const formData = new FormData(form);
      filters.statsMonth = String(formData.get("month")).trim() || filters.statsMonth;
      filters.statsSupplierId = String(formData.get("supplierId")).trim() || filters.statsSupplierId;
      filters.statsYear = Number(formData.get("year") || filters.statsYear);
      stats = await loadStats(authToken, filters.statsMonth, filters.statsSupplierId, filters.statsYear);
      currentView = "stats";
      render();
      return;
    }

    if (["supplier-save", "inspector-save", "user-save"].includes(form.dataset.form)) {
      const formData = new FormData(form);
      const collection = { "supplier-save": "suppliers", "inspector-save": "inspectors", "user-save": "users" }[form.dataset.form];
      const recordId = String(formData.get("id") || "").trim();
      const payload = Object.fromEntries(formData.entries());
      delete payload.id;
      if (recordId) await updateMasterData(authToken, collection, recordId, payload);
      else await createMasterData(authToken, collection, payload);
      await refreshState();
      currentView = "settings";
      render();
    }
  } catch (error) {
    alert(error.message);
  }
});

app.addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  if (!target) return;

  if (target.dataset.view) {
    currentView = target.dataset.view;
    if (target.dataset.taskId) selectedTaskId = target.dataset.taskId;
    if (target.dataset.taskIndex) selectedTaskId = state.tasks[Number(target.dataset.taskIndex)]?.id || selectedTaskId;
    if (target.dataset.materialId) filters.selectedMaterialId = target.dataset.materialId;
    render();
    return;
  }

  if (target.dataset.action === "logout") {
    clearSession();
    currentUser = null;
    authToken = "";
    renderLogin(app);
    return;
  }

  if (target.dataset.action === "reset-demo") {
    state = await resetDemoData(authToken);
    selectedTaskId = state.tasks[0]?.id || "";
    stats = await loadStats(authToken, filters.statsMonth, filters.statsSupplierId, filters.statsYear);
    currentView = "dashboard";
    render();
  }
});

app.addEventListener("change", handleLiveFilter);
app.addEventListener("input", handleLiveFilter);

function handleLiveFilter(event) {
  const target = event.target;
  if (target.dataset.action === "order-add-material-filter") {
    filterOrderAddMaterialOptions(target);
  }
  if (target.dataset.action === "order-add-material-select") {
    applyOrderAddMaterialSelection(target);
  }
  if (target.dataset.action === "customer-decision-toggle") {
    toggleReinspectionPanel(target);
  }
  if (target.dataset.action === "reinspection-material-toggle") {
    toggleReinspectionReportControls(target);
  }
  if (target.dataset.action === "material-file-upload") {
    syncMaterialFileList(target);
  }
  if (target.dataset.action === "material-filter") {
    filters[target.name] = target.value;
    applyMaterialFilters();
  }
  if (target.dataset.action === "task-filter") {
    filters[target.name] = target.value;
    applyTaskFilters();
  }
  if (target.dataset.action === "task-material-filter") {
    filters[target.name] = target.value;
    applyTaskMaterialFilters();
  }
}

function syncMaterialFileList(input) {
  const field = input.closest("[data-file-field]");
  if (!field) return;
  const textarea = field.querySelector(`[name="${input.dataset.targetField}"]`);
  const count = field.querySelector("[data-file-count]");
  const fileNames = Array.from(input.files || []).map((file) => file.name).filter(Boolean);
  const existing = String(textarea?.value || "").split("\n").map((item) => item.trim()).filter(Boolean);
  const merged = Array.from(new Set([...existing, ...fileNames]));
  if (textarea) textarea.value = merged.join("\n");
  if (count) count.textContent = merged.length ? `${merged.length} 个文件` : "未上传";
}

function toggleReinspectionPanel(select) {
  const form = select.closest("form");
  if (!form) return;
  const needsReinspection = select.value === "需要复检/返工";
  const panel = form.querySelector("[data-reinspection-panel]");
  const hint = form.querySelector("[data-reinspection-hint]");
  if (panel) panel.classList.toggle("is-hidden", !needsReinspection);
  if (hint) hint.classList.toggle("is-hidden", needsReinspection);
}

function toggleReinspectionReportControls(checkbox) {
  const line = checkbox.closest(".reinspection-line");
  if (!line) return;
  line.querySelectorAll("[data-reinspection-report-control]").forEach((control) => {
    control.disabled = !checkbox.checked;
  });
}

function filterOrderAddMaterialOptions(input) {
  const form = input.closest("form");
  if (!form) return;
  const keyword = normalizeText(input.value);
  const select = form.querySelector('select[data-role="order-add-material-select"]');
  if (!select) return;

  if (!select._allMaterialOptions) {
    select._allMaterialOptions = Array.from(select.options)
      .filter((option) => option.value)
      .map((option) => ({
        value: option.value,
        text: option.textContent || "",
        search: option.dataset.search || "",
        price: option.dataset.price || "0",
        disabled: option.disabled,
      }));
  }

  const matched = select._allMaterialOptions
    .filter((option) => !keyword || normalizeText(`${option.text} ${option.search}`).includes(keyword));
  select.innerHTML = "";
  select.append(new Option(matched.length ? "不新增" : "没有匹配物料", ""));
  for (const option of matched) {
    const item = new Option(option.text, option.value);
    item.dataset.search = option.search;
    item.dataset.price = option.price;
    item.disabled = option.disabled;
    select.append(item);
  }
  const firstAvailable = matched.find((option) => !option.disabled);
  if (keyword && firstAvailable) {
    select.value = firstAvailable.value;
  } else {
    select.value = "";
  }
  applyOrderAddMaterialSelection(select);
}

function applyOrderAddMaterialSelection(select) {
  const form = select.closest("form");
  if (!form) return;
  const option = select.selectedOptions[0];
  const price = form.querySelector('input[name="addPrice"]');
  if (price) price.value = option?.dataset?.price || "0";
}

function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function materialPayload(formData) {
  return {
    name: String(formData.get("name")).trim(),
    partNo: String(formData.get("partNo")).trim(),
    customerDrawingNo: String(formData.get("customerDrawingNo")).trim(),
    supplierDrawingNo: String(formData.get("supplierDrawingNo")).trim(),
    drawingExecutionTarget: String(formData.get("drawingExecutionTarget") || "customer").trim(),
    supplierId: String(formData.get("supplierId")).trim(),
    supplierUnitPrice: Number(formData.get("supplierUnitPrice") || 0),
    currency: "CNY",
    qcpNo: String(formData.get("qcpNo")).trim(),
    drawingStatus: String(formData.get("drawingStatus") || "customer").trim(),
    customerDrawingFiles: String(formData.get("customerDrawingFiles") || "").trim(),
    supplierDrawingFiles: String(formData.get("supplierDrawingFiles") || "").trim(),
    qcpFiles: String(formData.get("qcpFiles") || "").trim(),
    reportTemplateFiles: String(formData.get("reportTemplateFiles") || "").trim(),
    otherFiles: String(formData.get("otherFiles") || "").trim(),
    note: String(formData.get("note") || "").trim(),
  };
}

function applyMaterialFilters() {
  const query = normalizeSearch(filters.materialQuery || "");
  const supplierId = filters.materialSupplierId || "all";
  const drawingStatus = filters.materialDrawingStatus || "all";
  for (const row of app.querySelectorAll("[data-material-row]")) {
    const matchesQuery = !query || String(row.dataset.search || "").includes(query);
    const matchesSupplier = supplierId === "all" || row.dataset.supplierId === supplierId;
    const matchesDrawingStatus = drawingStatus === "all" || row.dataset.drawingStatus === drawingStatus;
    row.hidden = !(matchesQuery && matchesSupplier && matchesDrawingStatus);
  }
}

function applyTaskFilters() {
  const query = normalizeSearch(filters.taskQuery || "");
  const supplierId = filters.taskSupplierId || "all";
  const taskStatus = filters.taskStatus || "active";
  const taskMonth = filters.taskMonth || "";
  for (const row of app.querySelectorAll("[data-task-row]")) {
    const archived = row.dataset.archived === "true";
    const matchesArchive = taskStatus === "all" || (taskStatus === "archived" ? archived : !archived);
    const matchesQuery = !query || String(row.dataset.search || "").includes(query);
    const matchesSupplier = supplierId === "all" || row.dataset.supplierId === supplierId;
    const matchesMonth = !taskMonth || String(row.dataset.taskDate || "").startsWith(taskMonth);
    row.hidden = !(matchesArchive && matchesQuery && matchesSupplier && matchesMonth);
  }
}

function applyTaskMaterialFilters() {
  const query = normalizeSearch(filters.taskMaterialQuery || "");
  const supplierId = filters.taskMaterialSupplierId || "all";
  for (const row of app.querySelectorAll("[data-task-material-row]")) {
    const matchesQuery = !query || String(row.dataset.search || "").includes(query);
    const matchesSupplier = supplierId === "all" || row.dataset.supplierId === supplierId;
    row.hidden = !(matchesQuery && matchesSupplier);
  }
}

function normalizeSearch(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, "");
}

function collectMaterialReports(task, formData) {
  return (task?.materialLines || [])
    .map((line) => {
      const files = formData.getAll(`reportFile-${line.id}`).filter((item) => item && typeof item === "object" && item.name);
      const textValue = String(formData.get(`reportFileText-${line.id}`) || "").trim();
      const fileNames = files.map((file) => file.name).filter(Boolean);
      const value = fileNames.length ? fileNames.join("；") : textValue;
      return {
        lineId: line.id,
        materialId: line.materialId || "",
        partNo: line.partNo || "",
        name: fileNames.length ? fileNames.join("；") : (value ? value.split("?")[0].split("/").pop() || value : ""),
        url: textValue || value,
        uploaded: Boolean(value),
      };
    })
    .filter((item) => item.url);
}

function collectOrderMaterialLines(task, formData) {
  const lines = (task?.materialLines || [])
    .map((line) => ({
      id: line.id,
      materialId: String(formData.get(`lineMaterialId-${line.id}`) || line.materialId || ""),
      quantity: Number(formData.get(`lineQuantity-${line.id}`) || 0),
      supplierUnitPrice: Number(formData.get(`linePrice-${line.id}`) || 0),
      currency: line.currency || "CNY",
    }))
    .filter((line) => line.materialId && line.quantity > 0);
  const addMaterialId = String(formData.get("addMaterialId") || "").trim();
  if (addMaterialId) {
    lines.push({
      materialId: addMaterialId,
      quantity: Number(formData.get("addQuantity") || 1),
      supplierUnitPrice: Number(formData.get("addPrice") || 0),
      currency: "CNY",
    });
  }
  return lines;
}

function collectReinspectionReports(task, formData) {
  const selected = new Set(formData.getAll("reinspectionMaterialId").map(String));
  return (task?.materialLines || [])
    .filter((line) => selected.has(line.materialId))
    .map((line) => {
      const files = formData.getAll(`reinspectionReportFile-${line.id}`).filter((item) => item && typeof item === "object" && item.name);
      const textValue = String(formData.get(`reinspectionReportText-${line.id}`) || "").trim();
      const fileNames = files.map((file) => file.name).filter(Boolean);
      const value = fileNames.length ? fileNames.join("；") : textValue;
      return {
        lineId: line.id,
        materialId: line.materialId || "",
        partNo: line.partNo || "",
        name: fileNames.length ? fileNames.join("；") : (value ? value.split("?")[0].split("/").pop() || value : ""),
        url: textValue || value,
        uploaded: Boolean(value),
      };
    })
    .filter((item) => item.materialId);
}

function mergeReportDocuments(task, reportFilesText) {
  const documents = [...(task?.documents || [])];
  const otherDocs = documents.filter((doc) => doc.type !== "完整检验报告");
  const reportDocs = reportFilesText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((value) => ({
      type: "完整检验报告",
      name: value.split("?")[0].split("/").pop() || value,
      url: value,
      uploaded: true,
    }));
  return [...otherDocs, ...(reportDocs.length ? reportDocs : documents.filter((doc) => doc.type === "完整检验报告"))];
}
