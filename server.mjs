import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { seedState } from "./src/data.js";
import { canRoleManageTask, canUserManageCommercial, canUserManageMaterials, canUserManageQuality, getMonthlyInspectionStats, getSupplierYearStats } from "./src/rules.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const defaultStaticDir = __dirname;
const defaultDataFile = join(__dirname, "data", "database.json");
const sessions = new Map();

export function createApp({ dataFile = defaultDataFile, staticDir = defaultStaticDir } = {}) {
  const staticRoot = resolve(staticDir);
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url, dataFile);
        return;
      }
      await serveStatic(response, staticRoot, url.pathname);
    } catch (error) {
      sendJson(response, 500, { error: "SERVER_ERROR", message: error.message });
    }
  });
}

async function handleApi(request, response, url, dataFile) {
  if (request.method === "GET" && url.pathname === "/api/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/login") {
    const body = await readJsonBody(request);
    const state = await loadDatabase(dataFile);
    const user = state.users.find((item) => item.username === body.username && item.password === body.password);
    if (!user) {
      sendJson(response, 401, { error: "INVALID_LOGIN", message: "Invalid username or password." });
      return;
    }
    const token = randomUUID();
    sessions.set(token, user.id);
    sendJson(response, 200, { token, user: publicUser(user) });
    return;
  }

  const auth = await requireUser(request, dataFile);
  if (!auth.ok) {
    sendJson(response, auth.status, { error: auth.error, message: auth.message });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/state") {
    sendJson(response, 200, withoutPasswords(auth.state, auth.user));
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/stats") {
    const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
    const supplierId = url.searchParams.get("supplierId") || auth.state.suppliers[0]?.id || "";
    const year = Number(url.searchParams.get("year") || new Date().getFullYear());
    sendJson(response, 200, {
      monthly: getMonthlyInspectionStats(auth.state, month),
      supplierYear: getSupplierYearStats(auth.state, supplierId, year),
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/tasks") {
    if (!canRoleManageTask(auth.user.role)) {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Cannot create task." });
      return;
    }
    const body = await readJsonBody(request);
    const validation = validateTaskInput(body);
    if (!validation.ok) {
      sendJson(response, 400, { error: "INVALID_TASK", message: validation.message });
      return;
    }
    const supplierValidation = validateTaskSupplierMaterials(auth.state, body, body.supplierId);
    if (!supplierValidation.ok) {
      sendJson(response, 400, { error: "INVALID_TASK", message: supplierValidation.message });
      return;
    }
    const task = buildNewTask(auth.state, auth.user, body);
    auth.state.tasks.unshift(task);
    await saveDatabase(dataFile, auth.state);
    sendJson(response, 201, { task });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/materials") {
    if (!canUserManageMaterials(auth.user)) {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Cannot create material." });
      return;
    }
    const body = await readJsonBody(request);
    const validation = validateMaterialInput(body);
    if (!validation.ok) {
      sendJson(response, 400, { error: "INVALID_MATERIAL", message: validation.message });
      return;
    }
    const duplicate = findDuplicateMaterial(auth.state.materials, body);
    if (duplicate) {
      sendJson(response, 409, { error: "DUPLICATE_MATERIAL", message: `Material already exists: ${duplicate.partNo || duplicate.name}` });
      return;
    }
    const material = buildNewMaterial(body, auth.user);
    auth.state.materials.unshift(material);
    await saveDatabase(dataFile, auth.state);
    sendJson(response, 201, { material });
    return;
  }

  if (request.method === "PATCH" && url.pathname.startsWith("/api/materials/")) {
    if (!canUserManageMaterials(auth.user)) {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Cannot update material." });
      return;
    }
    const materialId = decodeURIComponent(url.pathname.replace("/api/materials/", ""));
    const material = auth.state.materials.find((item) => item.id === materialId);
    if (!material) {
      sendJson(response, 404, { error: "NOT_FOUND", message: "Material not found." });
      return;
    }
    const body = await readJsonBody(request);
    const beforeMaterial = structuredClone(material);
    updateMaterial(material, body, auth.user);
    const validation = validateMaterialRecord(material);
    if (!validation.ok) {
      Object.keys(material).forEach((key) => delete material[key]);
      Object.assign(material, beforeMaterial);
      sendJson(response, 400, { error: "INVALID_MATERIAL", message: validation.message });
      return;
    }
    await saveDatabase(dataFile, auth.state);
    sendJson(response, 200, { material });
    return;
  }

  if (request.method === "POST" && url.pathname.startsWith("/api/master-data/")) {
    const collection = decodeURIComponent(url.pathname.replace("/api/master-data/", ""));
    if (!canCreateMasterData(auth.user, collection)) {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Cannot create master data." });
      return;
    }
    const config = getMasterDataConfig(collection);
    if (!config) {
      sendJson(response, 404, { error: "NOT_FOUND", message: "Master data collection not found." });
      return;
    }
    const body = await readJsonBody(request);
    const record = buildMasterDataRecord(auth.state, collection, body);
    auth.state[config.key].push(record);
    await saveDatabase(dataFile, auth.state);
    sendJson(response, 201, { record: sanitizeMasterDataRecord(collection, record) });
    return;
  }

  if (request.method === "PATCH" && url.pathname.startsWith("/api/master-data/")) {
    const [, recordId] = url.pathname.replace("/api/master-data/", "").split("/");
    const collection = decodeURIComponent(url.pathname.replace("/api/master-data/", "").split("/")[0] || "");
    if (!canEditMasterData(auth.user, collection)) {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Cannot edit master data." });
      return;
    }
    const config = getMasterDataConfig(collection);
    if (!config || !recordId) {
      sendJson(response, 404, { error: "NOT_FOUND", message: "Master data record not found." });
      return;
    }
    const record = auth.state[config.key].find((item) => item.id === decodeURIComponent(recordId));
    if (!record) {
      sendJson(response, 404, { error: "NOT_FOUND", message: "Master data record not found." });
      return;
    }
    const body = await readJsonBody(request);
    updateMasterDataRecord(collection, record, body);
    await saveDatabase(dataFile, auth.state);
    sendJson(response, 200, { record: sanitizeMasterDataRecord(collection, record) });
    return;
  }

  if (request.method === "PATCH" && url.pathname.startsWith("/api/tasks/")) {
    const taskId = decodeURIComponent(url.pathname.replace("/api/tasks/", ""));
    const task = auth.state.tasks.find((item) => item.id === taskId);
    if (!task) {
      sendJson(response, 404, { error: "NOT_FOUND", message: "Task not found." });
      return;
    }
    const body = await readJsonBody(request);
    if (!canUpdateTaskFields(auth.user, body)) {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Cannot update task." });
      return;
    }
    const supplierValidation = validateTaskSupplierMaterials(auth.state, body, task.supplierId);
    if (!supplierValidation.ok) {
      sendJson(response, 400, { error: "INVALID_TASK", message: supplierValidation.message });
      return;
    }
    updateTask(task, body, auth.user, auth.state);
    await saveDatabase(dataFile, auth.state);
    sendJson(response, 200, { task });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/admin/reset") {
    if (auth.user.role !== "admin") {
      sendJson(response, 403, { error: "FORBIDDEN", message: "Admin only." });
      return;
    }
    const seeded = seedState();
    await saveDatabase(dataFile, seeded);
    sendJson(response, 200, withoutPasswords(seeded, auth.user));
    return;
  }

  sendJson(response, 404, { error: "NOT_FOUND", message: "API route not found." });
}

function validateTaskInput(body) {
  if (!String(body.renoldPo || "").trim()) return { ok: false, message: "Please enter RENOLD PO." };
  if (!String(body.supplierId || "").trim()) return { ok: false, message: "Please select supplier." };
  if (!hasTaskMaterialInput(body)) return { ok: false, message: "Please select material or enter product name." };
  return { ok: true };
}

function hasTaskMaterialInput(body) {
  if (Array.isArray(body.materialLines) && body.materialLines.some((line) => String(line.materialId || line.productName || "").trim())) return true;
  return Boolean(String(body.materialId || "").trim() || String(body.productName || "").trim());
}

function validateTaskSupplierMaterials(state, body, supplierId) {
  const selectedSupplierId = String(supplierId || "").trim();
  if (!selectedSupplierId) return { ok: true };
  const materialIds = [];
  if (Array.isArray(body.materialLines)) {
    for (const line of body.materialLines) {
      const materialId = String(line.materialId || "").trim();
      if (materialId) materialIds.push(materialId);
    }
  }
  const singleMaterialId = String(body.materialId || "").trim();
  if (singleMaterialId) materialIds.push(singleMaterialId);
  for (const materialId of materialIds) {
    const material = state.materials.find((item) => item.id === materialId);
    if (material && material.supplierId && material.supplierId !== selectedSupplierId) {
      const supplier = state.suppliers.find((item) => item.id === selectedSupplierId)?.name || "当前供应商";
      const materialSupplier = state.suppliers.find((item) => item.id === material.supplierId)?.name || "其它供应商";
      return { ok: false, message: `该订单供应商为 ${supplier}，不能选择 ${materialSupplier} 的物料：${material.name || material.partNo}` };
    }
  }
  return { ok: true };
}

function validateMaterialInput(body) {
  if (!String(body.name || "").trim()) return { ok: false, message: "Please enter material name." };
  if (!String(body.partNo || "").trim()) return { ok: false, message: "Please enter part number." };
  return validateMaterialRecord(body);
}

function validateMaterialRecord(body) {
  if (!String(body.customerDrawingNo || body.supplierDrawingNo || "").trim()) return { ok: false, message: "Please enter customer or supplier drawing number." };
  const executionTarget = normalizeDrawingExecutionTarget(body);
  if (executionTarget === "customer" && !String(body.customerDrawingNo || "").trim()) return { ok: false, message: "Execution drawing is set to customer drawing, but customer drawing number is empty." };
  if (executionTarget === "supplier" && !String(body.supplierDrawingNo || "").trim()) return { ok: false, message: "Execution drawing is set to supplier drawing, but supplier drawing number is empty." };
  return { ok: true };
}

function findDuplicateMaterial(materials, body) {
  const partNo = normalizeKey(body.partNo);
  const customerDrawingNo = normalizeKey(body.customerDrawingNo);
  const supplierDrawingNo = normalizeKey(body.supplierDrawingNo);
  return materials.find((material) => (
    (partNo && normalizeKey(material.partNo) === partNo)
    || (customerDrawingNo && normalizeKey(material.customerDrawingNo) === customerDrawingNo)
    || (supplierDrawingNo && normalizeKey(material.supplierDrawingNo) === supplierDrawingNo)
  ));
}

function getMasterDataConfig(collection) {
  return {
    suppliers: { key: "suppliers", prefix: "S" },
    inspectors: { key: "inspectors", prefix: "I" },
    users: { key: "users", prefix: "U" },
  }[collection];
}

function isAdmin(user) {
  return user?.role === "admin";
}

function canCreateMasterData(user, collection) {
  if (collection === "suppliers") return Boolean(user);
  return isAdmin(user);
}

function canEditMasterData(user) {
  return isAdmin(user);
}

function buildMasterDataRecord(state, collection, body) {
  const config = getMasterDataConfig(collection);
  const id = uniqueId(config.prefix, body.name || body.username || "record", state[config.key]);
  const record = { id };
  updateMasterDataRecord(collection, record, body, true);
  return record;
}

function updateMasterDataRecord(collection, record, body, creating = false) {
  if (collection === "suppliers") {
    assignText(record, body, ["name", "region", "contact", "phone", "email", "address"]);
    return;
  }
  if (collection === "inspectors") {
    assignText(record, body, ["userId", "name", "position", "email", "mobile"]);
    return;
  }
  if (collection === "users") {
    assignText(record, body, ["username", "name", "title", "role"]);
    if (creating || Object.hasOwn(body, "password")) record.password = String(body.password || "123456");
  }
}

function assignText(target, source, keys) {
  for (const key of keys) {
    if (Object.hasOwn(source, key)) target[key] = String(source[key] || "").trim();
  }
}

function uniqueId(prefix, value, records) {
  const base = String(value || "record")
    .toUpperCase()
    .replace(/@.*/, "")
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24) || "RECORD";
  let id = `${prefix}-${base}`;
  let index = 2;
  while (records.some((item) => item.id === id)) {
    id = `${prefix}-${base}-${index}`;
    index += 1;
  }
  return id;
}

function sanitizeMasterDataRecord(collection, record) {
  if (collection === "users") return publicUser(record);
  return record;
}

function normalizeKey(value) {
  return String(value || "").trim().toUpperCase();
}

function buildNewMaterial(body, user) {
  const partNo = String(body.partNo).trim();
  const now = new Date().toLocaleString("zh-CN");
  const drawingExecutionTarget = normalizeDrawingExecutionTarget(body);
  const material = {
    id: `M-${partNo.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now()}`,
    name: String(body.name).trim(),
    partNo,
    drawingNo: String(body.drawingNo || "").trim(),
    customerDrawingNo: String(body.customerDrawingNo || "").trim(),
    supplierDrawingNo: String(body.supplierDrawingNo || "").trim(),
    drawingExecutionTarget,
    supplierId: String(body.supplierId || "").trim(),
    supplierUnitPrice: Number(body.supplierUnitPrice || 0),
    currency: String(body.currency || "CNY").trim(),
    qcpNo: String(body.qcpNo || "").trim(),
    drawingStatus: String(body.drawingStatus || "customer").trim(),
    attachments: buildMaterialAttachments(body),
    drawingChanges: [],
    activity: [],
    note: String(body.note || "").trim(),
  };
  addMaterialActivity(material, user, "新增物料", `建立物料 ${material.partNo}`);
  material.createdAt = now;
  material.updatedAt = now;
  return material;
}

function buildMaterialAttachments(body) {
  return {
    customerDrawings: parseAttachmentLines(body.customerDrawingFiles),
    supplierDrawings: parseAttachmentLines(body.supplierDrawingFiles),
    qcpFiles: parseAttachmentLines(body.qcpFiles),
    reportTemplates: parseAttachmentLines(body.reportTemplateFiles),
    otherFiles: parseAttachmentLines(body.otherFiles),
  };
}

function parseAttachmentLines(value) {
  if (Array.isArray(value)) return value.map(normalizeAttachment).filter(Boolean);
  return String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(normalizeAttachment)
    .filter(Boolean);
}

function normalizeAttachment(value) {
  if (value && typeof value === "object") {
    const url = String(value.url || value.name || "").trim();
    if (!url) return null;
    return { name: String(value.name || attachmentNameFromUrl(url)).trim(), url };
  }
  const url = String(value || "").trim();
  if (!url) return null;
  return { name: attachmentNameFromUrl(url), url };
}

function attachmentNameFromUrl(url) {
  const clean = String(url).split("?")[0].replace(/\/$/, "");
  return decodeURIComponent(clean.split("/").pop() || url);
}

function updateMaterial(material, body, user) {
  const before = snapshotMaterial(material);
  for (const key of ["name", "partNo", "customerDrawingNo", "supplierDrawingNo", "supplierId", "qcpNo", "drawingStatus", "note"]) {
    if (Object.hasOwn(body, key)) material[key] = String(body[key] || "").trim();
  }
  if (Object.hasOwn(body, "drawingExecutionTarget")) material.drawingExecutionTarget = normalizeDrawingExecutionTarget(body, material);
  if (Object.hasOwn(body, "supplierUnitPrice")) material.supplierUnitPrice = Number(body.supplierUnitPrice || 0);
  if (Object.hasOwn(body, "currency")) material.currency = String(body.currency || "CNY").trim();
  if (hasAttachmentFields(body)) material.attachments = buildMaterialAttachments(body);
  if (hasMaterialUpdateContent(body)) {
    const changes = describeMaterialChanges(before, snapshotMaterial(material));
    addMaterialActivity(material, user, "修改物料", changes.length ? changes.join("；") : "更新物料资料");
  }
  if (!Array.isArray(material.drawingChanges)) material.drawingChanges = [];
  if (body.drawingChange && hasDrawingChangeContent(body.drawingChange)) {
    const change = buildDrawingChange(body.drawingChange);
    applyDrawingChangeToMaterial(material, change);
    material.drawingChanges.unshift(change);
    addMaterialActivity(material, user, "新增图纸变更", `${change.changeType || "图纸变更"}：${change.oldDrawingNo || "-"} -> ${change.newDrawingNo || "-"}`);
  }
  material.updatedAt = new Date().toLocaleString("zh-CN");
}

function hasMaterialUpdateContent(body) {
  return ["name", "partNo", "customerDrawingNo", "supplierDrawingNo", "drawingExecutionTarget", "supplierId", "qcpNo", "drawingStatus", "supplierUnitPrice", "currency", "note"].some((key) => Object.hasOwn(body, key)) || hasAttachmentFields(body);
}

function snapshotMaterial(material) {
  return {
    name: String(material.name || ""),
    partNo: String(material.partNo || ""),
    customerDrawingNo: String(material.customerDrawingNo || ""),
    supplierDrawingNo: String(material.supplierDrawingNo || ""),
    drawingExecutionTarget: normalizeDrawingExecutionTarget(material),
    supplierId: String(material.supplierId || ""),
    qcpNo: String(material.qcpNo || ""),
    drawingStatus: String(material.drawingStatus || ""),
    supplierUnitPrice: Number(material.supplierUnitPrice || 0),
    note: String(material.note || ""),
    customerDrawings: attachmentSnapshot(material.attachments?.customerDrawings),
    supplierDrawings: attachmentSnapshot(material.attachments?.supplierDrawings),
    qcpFiles: attachmentSnapshot(material.attachments?.qcpFiles),
    reportTemplates: attachmentSnapshot(material.attachments?.reportTemplates),
  };
}

function attachmentSnapshot(files = []) {
  return (files || []).map((file) => file.url || file.name || "").filter(Boolean).join(" | ");
}

function describeMaterialChanges(before, after) {
  const labels = {
    name: "物料名称",
    partNo: "零件号",
    customerDrawingNo: "客户图纸号",
    supplierDrawingNo: "供应商图纸号",
    drawingExecutionTarget: "执行图纸",
    supplierId: "供应商",
    qcpNo: "QCP 编号",
    drawingStatus: "图纸状态",
    supplierUnitPrice: "产品单价",
    note: "备注",
    customerDrawings: "客户图纸文件",
    supplierDrawings: "供应商图纸文件",
    qcpFiles: "QCP 文件",
    reportTemplates: "报告模板文件",
  };
  return Object.keys(labels)
    .filter((key) => before[key] !== after[key])
    .map((key) => `${labels[key]}：${formatMaterialValue(key, before[key])} -> ${formatMaterialValue(key, after[key])}`);
}

function formatMaterialValue(key, value) {
  if (key === "drawingStatus") return drawingStatusActivityLabel(value);
  if (key === "drawingExecutionTarget") return drawingExecutionTargetLabel(value);
  if (key === "supplierUnitPrice") return formatMoney(value);
  return String(value || "空");
}

function normalizeDrawingExecutionTarget(source = {}, fallback = {}) {
  const requested = String(source.drawingExecutionTarget || fallback.drawingExecutionTarget || "").trim();
  if (requested === "supplier") return "supplier";
  if (requested === "customer") return "customer";
  if (String(source.supplierDrawingNo || fallback.supplierDrawingNo || "").trim() && !String(source.customerDrawingNo || fallback.customerDrawingNo || "").trim()) return "supplier";
  return "customer";
}

function drawingExecutionTargetLabel(value) {
  return value === "supplier" ? "供应商图纸" : "客户图纸";
}

function addMaterialActivity(material, user, type, summary) {
  if (!Array.isArray(material.activity)) material.activity = [];
  material.activity.unshift({
    at: new Date().toLocaleString("zh-CN"),
    userId: user?.id || "",
    userName: user?.name || "System",
    type,
    summary,
  });
}

function drawingStatusActivityLabel(status) {
  return {
    customer: "按客户图纸",
    supplier_pending: "按供应商图纸，未确认",
    supplier_confirmed: "按供应商图纸，已由 RENOLD 确认",
  }[status] || status || "-";
}

function hasAttachmentFields(body) {
  return ["customerDrawingFiles", "supplierDrawingFiles", "qcpFiles", "reportTemplateFiles", "otherFiles"].some((key) => Object.hasOwn(body, key));
}

function hasDrawingChangeContent(change) {
  return ["changeDate", "changeType", "oldDrawingNo", "newDrawingNo", "confirmationStatus", "confirmedBy", "note", "attachmentFiles"]
    .some((key) => String(change[key] || "").trim());
}

function buildDrawingChange(change) {
  return {
    id: `DC-${Date.now()}`,
    changeDate: String(change.changeDate || new Date().toISOString().slice(0, 10)).trim(),
    changeType: String(change.changeType || "").trim(),
    drawingTarget: ["customer", "supplier"].includes(String(change.drawingTarget || "").trim()) ? String(change.drawingTarget).trim() : "customer",
    drawingUsage: ["execution", "reference"].includes(String(change.drawingUsage || "").trim()) ? String(change.drawingUsage).trim() : "reference",
    oldDrawingNo: String(change.oldDrawingNo || "").trim(),
    newDrawingNo: String(change.newDrawingNo || "").trim(),
    confirmationStatus: String(change.confirmationStatus || "").trim(),
    confirmedBy: String(change.confirmedBy || "").trim(),
    note: String(change.note || "").trim(),
    attachments: parseAttachmentLines(change.attachmentFiles),
  };
}

function applyDrawingChangeToMaterial(material, change) {
  if (!change.newDrawingNo && !change.attachments.length) return;
  if (!material.attachments) material.attachments = { customerDrawings: [], supplierDrawings: [], qcpFiles: [], reportTemplates: [], otherFiles: [] };
  if (change.drawingTarget === "customer") {
    if (change.newDrawingNo) material.customerDrawingNo = change.newDrawingNo;
    if (change.attachments.length) material.attachments.customerDrawings = change.attachments;
  }
  if (change.drawingTarget === "supplier") {
    if (change.newDrawingNo) material.supplierDrawingNo = change.newDrawingNo;
    if (change.attachments.length) material.attachments.supplierDrawings = change.attachments;
  }
  if (change.drawingUsage === "execution") material.drawingExecutionTarget = change.drawingTarget;
  if (change.drawingUsage === "reference" && normalizeDrawingExecutionTarget(material) === change.drawingTarget) {
    const alternate = change.drawingTarget === "customer" ? "supplier" : "customer";
    material.drawingExecutionTarget = alternate;
  }
  material.drawingExecutionTarget = normalizeDrawingExecutionTarget(material);
}

function buildNewTask(state, user, body) {
  const nextNumber = String(state.tasks.length + 1).padStart(3, "0");
  const now = new Date().toLocaleString("zh-CN");
  const materialLines = buildTaskMaterialLines(state, body);
  const primaryLine = materialLines[0] || {};
  const totalQuantity = materialLines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  return {
    id: `REN-QA-${new Date().getFullYear()}-${nextNumber}`,
    customerId: "C-RENOLD",
    renoldPo: String(body.renoldPo).trim(),
    renoldContact: String(body.renoldContact || "RENOLD Operations").trim(),
    supplierId: String(body.supplierId || primaryLine.supplierId || "").trim(),
    materialId: String(body.materialId || primaryLine.materialId || "").trim(),
    supplierContact: String(body.supplierContact || "").trim(),
    factoryAddress: String(body.factoryAddress || "").trim(),
    productName: summarizeMaterialNames(materialLines, body.productName),
    partNo: String(body.partNo || primaryLine.partNo || "").trim(),
    drawingNo: String(body.drawingNo || primaryLine.drawingNo || "").trim(),
    quantity: totalQuantity || Number(body.quantity || 1),
    materialLines,
    orderDate: String(body.orderDate || new Date().toISOString().slice(0, 10)),
    inspectionWindow: String(body.plannedInspectionDate || "").trim(),
    plannedInspectionDate: String(body.plannedInspectionDate || "").trim(),
    customerExpectedDeliveryDate: String(body.customerExpectedDeliveryDate || "").trim(),
    supplierConfirmedShipDate: String(body.supplierConfirmedShipDate || "").trim(),
    actualInspectionDate: "",
    inspectorId: String(body.inspectorId || "I-JUNHAO"),
    inspectionLocation: String(body.inspectionLocation || "供应商工厂"),
    notifiedRenold: false,
    notificationDate: "",
    status: "新建任务",
    result: "待客户确认",
    issueSummary: "",
    supplierCorrectionRequired: false,
    renoldConfirmationRequired: false,
    correctionDueDate: "",
    reinspectionOfTaskId: "",
    reportNo: "",
    reportStatus: "未开始",
    reportCompletedDate: "",
    sentToRenoldDate: "",
    sentEmailNote: "",
    billingMonth: "",
    fee: Number(body.fee || state.settings.defaultFee || 0),
    currency: state.settings.defaultCurrency || "CNY",
    billingStatus: "未计费",
    invoiceNo: "",
    invoiceDate: "",
    paymentDate: "",
    financeNote: "",
    documents: state.settings.documentTypes.slice(0, 6).map((type) => ({ type, name: "", uploaded: false })),
    missingDocumentNote: "",
    responsibleParty: "我方",
    risks: [],
    ownerId: user.id,
    updatedAt: now,
    activity: [{ at: now, text: `${user.name} 新建检验任务。` }],
  };
}

function buildTaskMaterialLines(state, body) {
  const rawLines = Array.isArray(body.materialLines) && body.materialLines.length
    ? body.materialLines
    : [{ materialId: body.materialId, productName: body.productName, partNo: body.partNo, drawingNo: body.drawingNo, quantity: body.quantity, supplierUnitPrice: body.supplierUnitPrice }];

  return rawLines
    .filter((line) => String(line.materialId || line.productName || "").trim())
    .map((line, index) => {
      const material = state.materials.find((item) => item.id === line.materialId);
      const quantity = Number(line.quantity || 1);
      const supplierUnitPrice = Number(line.supplierUnitPrice ?? material?.supplierUnitPrice ?? 0);
      const currency = String(line.currency || material?.currency || state.settings.defaultCurrency || "CNY");
      const productName = String(line.productName || material?.name || "").trim();
      return {
        id: String(line.id || `L${index + 1}`),
        materialId: String(line.materialId || material?.id || "").trim(),
        name: productName,
        productName,
        partNo: String(line.partNo || material?.partNo || "").trim(),
        drawingNo: String(line.drawingNo || material?.drawingNo || "").trim(),
        customerDrawingNo: String(line.customerDrawingNo || material?.customerDrawingNo || "").trim(),
        supplierDrawingNo: String(line.supplierDrawingNo || material?.supplierDrawingNo || "").trim(),
        qcpNo: String(line.qcpNo || material?.qcpNo || "").trim(),
        supplierId: String(line.supplierId || material?.supplierId || body.supplierId || "").trim(),
        quantity,
        supplierUnitPrice,
        currency,
        lineAmount: Number((quantity * supplierUnitPrice).toFixed(2)),
        result: String(line.result || "").trim(),
        note: String(line.note || "").trim(),
      };
    });
}

function snapshotOrder(task) {
  return {
    orderDate: String(task.orderDate || ""),
    customerExpectedDeliveryDate: String(task.customerExpectedDeliveryDate || ""),
    supplierConfirmedShipDate: String(task.supplierConfirmedShipDate || ""),
    orderVersion: String(task.orderVersion || "V1"),
    materialLines: normalizeOrderLinesForCompare(task.materialLines || []),
  };
}

function normalizeOrderLinesForCompare(lines) {
  return (lines || []).map((line, index) => ({
    key: lineCompareKey(line, index),
    productName: String(line.productName || line.name || ""),
    partNo: String(line.partNo || ""),
    quantity: Number(line.quantity || 0),
    supplierUnitPrice: Number(line.supplierUnitPrice || 0),
  }));
}

function lineCompareKey(line, index) {
  return String(line.materialId || line.id || line.partNo || line.productName || `line-${index + 1}`);
}

function nextOrderVersion(value) {
  const match = String(value || "V1").trim().match(/^V(\d+)$/i);
  if (!match) return "V2";
  return `V${Number(match[1]) + 1}`;
}

function describeOrderChanges(before, task) {
  const after = snapshotOrder(task);
  const changes = [];
  const labels = {
    orderDate: "下单时间",
    customerExpectedDeliveryDate: "客户期望交货时间",
    supplierConfirmedShipDate: "供应商承诺交货时间",
  };
  for (const key of Object.keys(labels)) {
    if (before[key] !== after[key]) changes.push(`${labels[key]}：${displayValue(before[key])} → ${displayValue(after[key])}`);
  }
  changes.push(...describeMaterialLineChanges(before.materialLines, after.materialLines));
  return changes;
}

function describeMaterialLineChanges(beforeLines, afterLines) {
  const beforeMap = new Map(beforeLines.map((line) => [line.key, line]));
  const afterMap = new Map(afterLines.map((line) => [line.key, line]));
  const changes = [];
  for (const line of afterLines) {
    const before = beforeMap.get(line.key);
    if (!before) {
      changes.push(`新增品种：${lineLabel(line)}，数量 ${formatNumber(line.quantity)}，单价 ${formatMoney(line.supplierUnitPrice)}`);
      continue;
    }
    const lineChanges = [];
    if (before.quantity !== line.quantity) lineChanges.push(`数量 ${formatNumber(before.quantity)} → ${formatNumber(line.quantity)}`);
    if (before.supplierUnitPrice !== line.supplierUnitPrice) lineChanges.push(`单价 ${formatMoney(before.supplierUnitPrice)} → ${formatMoney(line.supplierUnitPrice)}`);
    if (lineChanges.length) changes.push(`${lineLabel(line)}：${lineChanges.join("；")}`);
  }
  for (const line of beforeLines) {
    if (!afterMap.has(line.key)) changes.push(`删除品种：${lineLabel(line)}`);
  }
  return changes;
}

function lineLabel(line) {
  return [line.productName, line.partNo].filter(Boolean).join(" / ") || "未命名物料";
}

function displayValue(value) {
  return String(value || "空");
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function formatMoney(value) {
  return `¥${Number(value || 0).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
}

function summarizeMaterialNames(lines, fallback = "") {
  if (!lines.length) return String(fallback || "").trim();
  const firstName = lines[0].productName || lines[0].name || "";
  return lines.length === 1 ? firstName : `${firstName} +${lines.length - 1}`;
}

function updateTask(task, body, user, state) {
  const beforeOrder = snapshotOrder(task);
  const allowed = [
    "status",
    "actualInspectionDate",
    "plannedInspectionDate",
    "inspectorId",
    "notifiedRenold",
    "notificationDate",
    "result",
    "issueSummary",
    "supplierCorrectionRequired",
    "renoldConfirmationRequired",
    "correctionDueDate",
    "reportNo",
    "reportStatus",
    "reportCompletedDate",
    "sentToRenoldDate",
    "sentEmailNote",
    "billingMonth",
    "fee",
    "billingStatus",
    "invoiceNo",
    "invoiceDate",
    "paymentDate",
    "financeNote",
    "missingDocumentNote",
    "responsibleParty",
    "orderDate",
    "customerExpectedDeliveryDate",
    "supplierConfirmedShipDate",
    "customerDecision",
    "orderVersion",
    "orderVersionNote",
    "reinspectionPlannedDate",
    "reinspectionNote",
    "reinspectionMaterialIds",
    "reinspectionReports",
    "materialReports",
  ];
  for (const key of allowed) {
    if (Object.hasOwn(body, key)) task[key] = body[key];
  }
  if (Array.isArray(body.documents)) task.documents = body.documents;
  if (Array.isArray(body.materialReports)) task.materialReports = body.materialReports;
  if (Array.isArray(body.reinspectionMaterialIds)) task.reinspectionMaterialIds = body.reinspectionMaterialIds;
  if (Array.isArray(body.reinspectionReports)) task.reinspectionReports = body.reinspectionReports;
  if (Array.isArray(body.materialLines)) {
    const materialLines = buildTaskMaterialLines(state, { ...body, supplierId: task.supplierId });
    const primaryLine = materialLines[0] || {};
    task.materialLines = materialLines;
    task.materialId = String(primaryLine.materialId || "");
    task.productName = summarizeMaterialNames(materialLines, task.productName);
    task.partNo = String(primaryLine.partNo || "");
    task.drawingNo = String(primaryLine.drawingNo || "");
    task.quantity = materialLines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  }
  if (Array.isArray(body.risks)) task.risks = body.risks;
  const orderSummaryTouched = ["orderDate", "customerExpectedDeliveryDate", "supplierConfirmedShipDate", "orderVersion", "orderVersionNote", "materialLines"]
    .some((key) => Object.hasOwn(body, key));
  const orderChanges = describeOrderChanges(beforeOrder, task);
  const manualVersionChange = Object.hasOwn(body, "orderVersion") && beforeOrder.orderVersion !== String(task.orderVersion || "V1");
  if (orderChanges.length && !manualVersionChange) {
    task.orderVersion = nextOrderVersion(beforeOrder.orderVersion);
  }
  if ((orderChanges.length || manualVersionChange) && orderSummaryTouched) {
    if (!Array.isArray(task.orderVersionHistory)) task.orderVersionHistory = [];
    task.orderVersionHistory.unshift({
      at: new Date().toLocaleString("zh-CN"),
      userId: user?.id || "",
      userName: user?.name || "System",
      version: String(task.orderVersion || "V1").trim(),
      note: String(body.orderVersionNote || "").trim(),
      changes: orderChanges.join("；"),
    });
  }
  if (body.customerDecision === "需要复检/返工") task.status = "待复检";
  if (body.customerDecision === "放行") {
    task.reinspectionPlannedDate = "";
    task.reinspectionNote = "";
    task.reinspectionMaterialIds = [];
    task.reinspectionReports = [];
    task.renoldConfirmationRequired = false;
  }
  if (typeof body.note === "string" && body.note.trim()) {
    task.activity.unshift({ at: new Date().toLocaleString("zh-CN"), text: `${user.name} 记录：${body.note.trim()}` });
  }
  task.updatedAt = new Date().toLocaleString("zh-CN");
}

function canUpdateTaskFields(user, body) {
  const sharedFields = new Set(["status", "plannedInspectionDate", "notifiedRenold", "notificationDate", "note"]);
  const qualityFields = new Set([
    "actualInspectionDate",
    "inspectorId",
    "result",
    "issueSummary",
    "supplierCorrectionRequired",
    "renoldConfirmationRequired",
    "correctionDueDate",
    "reportNo",
    "reportStatus",
    "reportCompletedDate",
    "sentToRenoldDate",
    "sentEmailNote",
    "documents",
    "risks",
  ]);
  const commercialFields = new Set([
    "billingMonth",
    "billingStatus",
    "invoiceNo",
    "invoiceDate",
    "paymentDate",
    "financeNote",
    "missingDocumentNote",
    "responsibleParty",
    "orderDate",
    "customerExpectedDeliveryDate",
    "supplierConfirmedShipDate",
    "customerDecision",
    "orderVersion",
    "orderVersionNote",
    "reinspectionPlannedDate",
    "reinspectionNote",
    "reinspectionMaterialIds",
    "reinspectionReports",
    "materialReports",
    "materialLines",
  ]);

  const keys = Object.keys(body);
  if (!keys.length) return true;
  const canShared = canRoleManageTask(user.role);
  const canQuality = canUserManageQuality(user);
  const canCommercial = canUserManageCommercial(user);

  return keys.every((key) => (
    (sharedFields.has(key) && canShared)
    || (qualityFields.has(key) && canQuality)
    || (commercialFields.has(key) && canCommercial)
  ));
}

async function requireUser(request, dataFile) {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const userId = sessions.get(token);
  if (!userId) return { ok: false, status: 401, error: "UNAUTHORIZED", message: "Please log in." };
  const state = await loadDatabase(dataFile);
  const user = state.users.find((item) => item.id === userId);
  if (!user) return { ok: false, status: 401, error: "UNAUTHORIZED", message: "User not found." };
  return { ok: true, state, user };
}

async function loadDatabase(dataFile) {
  if (!existsSync(dataFile)) {
    const seeded = seedState();
    await saveDatabase(dataFile, seeded);
    return seeded;
  }
  const state = JSON.parse(await readFile(dataFile, "utf8"));
  const normalized = normalizeState(state);
  if (normalized.changed) await saveDatabase(dataFile, normalized.state);
  return normalized.state;
}

function normalizeState(state) {
  const seeded = seedState();
  let changed = false;
  const next = { ...state };
  if (!Array.isArray(next.users)) next.users = [];
  for (const seededUser of seeded.users) {
    const existingUser = next.users.find((user) => user.username === seededUser.username);
    if (!existingUser) {
      next.users.push(seededUser);
      changed = true;
    } else {
      for (const key of ["id", "name", "title", "role", "password"]) {
        if (existingUser[key] !== seededUser[key]) {
          existingUser[key] = seededUser[key];
          changed = true;
        }
      }
    }
  }
  for (const key of ["customers", "suppliers", "inspectors", "materials", "settings"]) {
    if (!next[key] || (Array.isArray(next[key]) && !next[key].length)) {
      next[key] = seeded[key];
      changed = true;
    }
  }
  if (next.settings?.defaultCurrency !== "CNY") {
    next.settings.defaultCurrency = "CNY";
    changed = true;
  }
  if (next.settings && Number(next.settings.defaultFee || 0) !== 0) {
    next.settings.defaultFee = 0;
    changed = true;
  }
  next.suppliers = next.suppliers.map((supplier) => {
    const seededSupplier = seeded.suppliers.find((item) => item.id === supplier.id);
    const patched = { ...supplier };
    if (!Object.hasOwn(patched, "email")) {
      patched.email = seededSupplier?.email || "";
      changed = true;
    }
    return patched;
  });
  next.inspectors = next.inspectors.map((inspector) => {
    const seededInspector = seeded.inspectors.find((item) => item.id === inspector.id || item.userId === inspector.userId);
    const patched = { ...inspector };
    for (const key of ["position", "email", "mobile"]) {
      if (!Object.hasOwn(patched, key)) {
        patched[key] = seededInspector?.[key] || "";
        changed = true;
      }
    }
    if (Object.hasOwn(patched, "region")) {
      delete patched.region;
      changed = true;
    }
    return patched;
  });
  if (!Array.isArray(next.materials) || !next.materials.length) {
    next.materials = seeded.materials;
    changed = true;
  }
  next.materials = next.materials.map((material) => {
    const seededMaterial = seeded.materials.find((item) => item.id === material.id || item.partNo === material.partNo);
    const patched = { ...material };
    if (!Object.hasOwn(patched, "supplierUnitPrice")) {
      patched.supplierUnitPrice = seededMaterial?.supplierUnitPrice || 0;
      changed = true;
    }
    if (patched.currency !== "CNY") {
      patched.currency = "CNY";
      changed = true;
    }
    if (!patched.drawingStatus) {
      patched.drawingStatus = seededMaterial?.drawingStatus || "customer";
      changed = true;
    }
    if (!patched.attachments) {
      patched.attachments = seededMaterial?.attachments || { customerDrawings: [], supplierDrawings: [], qcpFiles: [], reportTemplates: [], otherFiles: [] };
      changed = true;
    }
    if (!Array.isArray(patched.drawingChanges)) {
      patched.drawingChanges = seededMaterial?.drawingChanges || [];
      changed = true;
    }
    if (!Array.isArray(patched.activity)) {
      patched.activity = seededMaterial?.activity || [];
      changed = true;
    }
    return patched;
  });
  if (Array.isArray(next.tasks)) {
    next.tasks = next.tasks.map((task) => {
      const material = next.materials.find((item) => item.partNo === task.partNo || item.drawingNo === task.drawingNo);
      const patched = { ...task };
      if (!patched.materialId && material) {
        patched.materialId = material.id;
        changed = true;
      }
      if (patched.ownerId === "U-COORD") {
        patched.ownerId = "U-YULING";
        changed = true;
      }
      if (patched.inspectorId === "I-DAVID") {
        patched.inspectorId = "I-JUNHAO";
        changed = true;
      }
      if (!Array.isArray(patched.materialLines) || !patched.materialLines.length) {
        patched.materialLines = buildTaskMaterialLines(next, {
          supplierId: patched.supplierId,
          materialId: patched.materialId || material?.id || "",
          productName: patched.productName,
          partNo: patched.partNo,
          drawingNo: patched.drawingNo,
          quantity: patched.quantity,
        });
        changed = true;
      }
      patched.materialLines = patched.materialLines.map((line) => {
        const updatedLine = { ...line };
        if (updatedLine.currency !== "CNY") {
          updatedLine.currency = "CNY";
          changed = true;
        }
        return updatedLine;
      });
      if (patched.currency !== "CNY") {
        patched.currency = "CNY";
        changed = true;
      }
      if (Number(patched.fee || 0) !== 0) {
        patched.fee = 0;
        changed = true;
      }
      for (const key of ["customerExpectedDeliveryDate", "supplierConfirmedShipDate"]) {
        if (!Object.hasOwn(patched, key)) {
          patched[key] = "";
          changed = true;
        }
      }
      if (!Object.hasOwn(patched, "orderVersion")) {
        patched.orderVersion = "V1";
        changed = true;
      }
      if (!Array.isArray(patched.orderVersionHistory)) {
        patched.orderVersionHistory = [];
        changed = true;
      }
      if (!Array.isArray(patched.materialReports)) {
        patched.materialReports = [];
        changed = true;
      }
      if (!Array.isArray(patched.reinspectionMaterialIds)) {
        patched.reinspectionMaterialIds = [];
        changed = true;
      }
      if (!Array.isArray(patched.reinspectionReports)) {
        patched.reinspectionReports = [];
        changed = true;
      }
      for (const key of ["reinspectionPlannedDate", "reinspectionNote", "customerDecision"]) {
        if (!Object.hasOwn(patched, key)) {
          patched[key] = key === "customerDecision" ? "待客户确认" : "";
          changed = true;
        }
      }
      return patched;
    });
  } else {
    next.tasks = seeded.tasks;
    changed = true;
  }
  return { state: next, changed };
}

async function saveDatabase(dataFile, state) {
  await mkdir(resolve(dataFile, ".."), { recursive: true });
  await writeFile(dataFile, JSON.stringify(state, null, 2), "utf8");
}

async function serveStatic(response, staticRoot, pathname) {
  const requestPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(resolve(staticRoot, `.${decodeURIComponent(requestPath)}`));
  if (!filePath.startsWith(staticRoot)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }
  const content = await readFile(filePath);
  response.writeHead(200, { "content-type": contentType(filePath) });
  response.end(content);
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function withoutPasswords(state, user = null) {
  return {
    ...state,
    users: isAdmin(user) ? state.users.map(publicUser) : [],
  };
}

function publicUser(user) {
  const { password, ...safeUser } = user;
  return safeUser;
}

function contentType(filePath) {
  return {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
  }[extname(filePath)] || "application/octet-stream";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4175);
  const host = process.env.HOST || "127.0.0.1";
  const server = createApp();
  server.listen(port, host, () => {
    console.log(`Inspection ERP server running at http://${host}:${port}`);
  });
}
