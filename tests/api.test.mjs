import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.mjs";

async function startTestServer() {
  const dir = await mkdtemp(join(tmpdir(), "inspection-api-"));
  const dataDir = join(dir, "data");
  await mkdir(dataDir, { recursive: true });
  const dataFile = join(dataDir, "database.json");
  const server = createApp({ dataFile, staticDir: dir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { dir, server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function login(baseUrl, username = "yuling.wang@kas.group") {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: "123456" }),
  });
  assert.equal(response.status, 200);
  return response.json();
}

test("server supports login and inspection state reads", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token, user } = await login(baseUrl, "norris.you@kas.group");
    assert.equal(user.role, "admin");
    const stateResponse = await fetch(`${baseUrl}/api/state`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(stateResponse.status, 200);
    const state = await stateResponse.json();
    assert.equal(state.customers[0].name, "RENOLD");
    assert.equal(state.tasks.some((task) => task.id === "REN-QA-2026-001"), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("coordinator can create and update inspection tasks", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "yuling.wang@kas.group");
    const createResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        renoldPo: "RNL-45900",
        supplierId: "S-SHINELINK",
        productName: "Inspection Sample",
        partNo: "IS-01",
        quantity: 10,
        plannedInspectionDate: "2026-07-15",
        customerExpectedDeliveryDate: "2026-08-30",
        supplierConfirmedShipDate: "2026-08-20",
      }),
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    assert.equal(created.task.status, "新建任务");
    assert.equal(created.task.customerExpectedDeliveryDate, "2026-08-30");
    assert.equal(created.task.supplierConfirmedShipDate, "2026-08-20");

    const updateResponse = await fetch(`${baseUrl}/api/tasks/${created.task.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ status: "已预约", note: "与供应商确认 7 月中旬检验" }),
    });
    assert.equal(updateResponse.status, 200);
    const updated = await updateResponse.json();
    assert.equal(updated.task.status, "已预约");
    assert.equal(updated.task.activity[0].text.includes("与供应商确认"), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("coordinator can create inspection task before inspection date is known", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "yuling.wang@kas.group");
    const createResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        renoldPo: "RNL-45910",
        supplierId: "S-SHINELINK",
        materialId: "M-RW-2207",
        customerExpectedDeliveryDate: "2026-08-30",
      }),
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    assert.equal(created.task.plannedInspectionDate, "");
    assert.equal(created.task.supplierConfirmedShipDate, "");
    assert.equal(created.task.status, "新建任务");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("quality manager can create material and task can reference it", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "hongqun.xi@kas.group");
    const materialResponse = await fetch(`${baseUrl}/api/materials`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Custom Coupling",
        partNo: "CC-100",
        customerDrawingNo: "REN-CC-100",
        supplierDrawingNo: "SUP-CC-100-A",
        supplierId: "S-SHINELINK",
      }),
    });
    assert.equal(materialResponse.status, 201);
    const { material } = await materialResponse.json();

    const createTaskResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        renoldPo: "RNL-45901",
        supplierId: "S-SHINELINK",
        materialId: material.id,
        plannedInspectionDate: "2026-07-16",
      }),
    });
    assert.equal(createTaskResponse.status, 201);
    const created = await createTaskResponse.json();
    assert.equal(created.task.materialId, material.id);
    assert.equal(created.task.productName, "Custom Coupling");
    assert.equal(created.task.partNo, "CC-100");
    assert.equal(created.task.materialLines[0].customerDrawingNo, "REN-CC-100");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("quality manager can create material with drawing status and attachment links", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "hongqun.xi@kas.group");
    const materialResponse = await fetch(`${baseUrl}/api/materials`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Template Managed Part",
        partNo: "TMP-200",
        customerDrawingNo: "REN-TMP-200-A",
        supplierDrawingNo: "SUP-TMP-200-B",
        supplierId: "S-SHINELINK",
        supplierUnitPrice: 12.5,
        drawingStatus: "supplier_confirmed",
        customerDrawingFiles: "https://example.com/customer-a.pdf\nhttps://example.com/customer-b.pdf",
        supplierDrawingFiles: "https://example.com/supplier.pdf",
        qcpFiles: "https://example.com/qcp.pdf",
        reportTemplateFiles: "https://example.com/report-template.xlsx",
        otherFiles: "https://example.com/other.zip",
      }),
    });

    assert.equal(materialResponse.status, 201);
    const { material } = await materialResponse.json();
    assert.equal(material.currency, "CNY");
    assert.equal(material.drawingStatus, "supplier_confirmed");
    assert.equal(material.attachments.customerDrawings.length, 2);
    assert.equal(material.attachments.supplierDrawings[0].url, "https://example.com/supplier.pdf");
    assert.equal(material.attachments.reportTemplates[0].url, "https://example.com/report-template.xlsx");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("non-quality manager cannot create material", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "yuling.wang@kas.group");
    const materialResponse = await fetch(`${baseUrl}/api/materials`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Manager Blocked Part",
        partNo: "MBP-100",
        customerDrawingNo: "REN-MBP-100",
        supplierId: "S-SHINELINK",
      }),
    });

    assert.equal(materialResponse.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("quality manager cannot create duplicate material by part number or drawing number", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "hongqun.xi@kas.group");
    const duplicatePartResponse = await fetch(`${baseUrl}/api/materials`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Duplicate Chain Wheel",
        partNo: "RW-2207",
        customerDrawingNo: "NEW-DWG",
        supplierId: "S-SHINELINK",
      }),
    });
    assert.equal(duplicatePartResponse.status, 409);

    const duplicateDrawingResponse = await fetch(`${baseUrl}/api/materials`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Duplicate Drawing",
        partNo: "UNIQUE-001",
        customerDrawingNo: "DWG-2207-A",
        supplierId: "S-SHINELINK",
      }),
    });
    assert.equal(duplicateDrawingResponse.status, 409);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("quality manager can update material technical info and append drawing change history", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "hongqun.xi@kas.group");
    const response = await fetch(`${baseUrl}/api/materials/M-RW-2207`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        drawingStatus: "supplier_confirmed",
        drawingExecutionTarget: "supplier",
        customerDrawingNo: "DWG-2207-B",
        supplierDrawingNo: "SL-RW-2207-R2",
        qcpNo: "QCP-RW-2207-R2",
        supplierUnitPrice: 22.5,
        reportTemplateFiles: "https://example.com/template-r2.xlsx",
        drawingChange: {
          changeDate: "2026-07-01",
          changeType: "RENOLD 确认",
          drawingTarget: "supplier",
          drawingUsage: "execution",
          oldDrawingNo: "SL-RW-2207",
          newDrawingNo: "SL-RW-2207-R2",
          confirmationStatus: "已确认",
          confirmedBy: "RENOLD email",
          attachmentFiles: "https://example.com/renold-confirmation.eml",
          note: "Supplier drawing accepted by RENOLD.",
        },
      }),
    });

    assert.equal(response.status, 200);
    const { material } = await response.json();
    assert.equal(material.drawingStatus, "supplier_confirmed");
    assert.equal(material.drawingExecutionTarget, "supplier");
    assert.equal(material.customerDrawingNo, "DWG-2207-B");
    assert.equal(material.supplierDrawingNo, "SL-RW-2207-R2");
    assert.equal(material.supplierUnitPrice, 22.5);
    assert.equal(material.attachments.reportTemplates[0].url, "https://example.com/template-r2.xlsx");
    assert.equal(material.attachments.supplierDrawings[0].url, "https://example.com/renold-confirmation.eml");
    assert.equal(material.drawingChanges.length, 1);
    assert.equal(material.drawingChanges[0].changeType, "RENOLD 确认");
    assert.equal(material.drawingChanges[0].drawingTarget, "supplier");
    assert.equal(material.drawingChanges[0].drawingUsage, "execution");
    assert.equal(material.drawingChanges[0].attachments[0].url, "https://example.com/renold-confirmation.eml");
    assert.equal(material.activity[0].type, "新增图纸变更");
    assert.equal(material.activity[1].type, "修改物料");
    assert.equal(material.activity[1].summary.includes("客户图纸号"), true);
    assert.equal(material.activity[1].summary.includes("产品单价"), true);
    assert.equal(material.activity[1].summary.includes("报告模板文件"), true);
    assert.equal(material.activity[0].userName, "Hongqun Xi");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("material execution drawing must point to an existing drawing number", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "hongqun.xi@kas.group");
    const response = await fetch(`${baseUrl}/api/materials/M-RW-2207`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        supplierDrawingNo: "",
        drawingExecutionTarget: "supplier",
      }),
    });

    assert.equal(response.status, 400);
    const stateResponse = await fetch(`${baseUrl}/api/state`, { headers: { authorization: `Bearer ${token}` } });
    const state = await stateResponse.json();
    const material = state.materials.find((item) => item.id === "M-RW-2207");
    assert.equal(material.supplierDrawingNo, "SL-RW-2207");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("task creation accepts multiple material lines and snapshots supplier prices", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "yuling.wang@kas.group");
    const stateResponse = await fetch(`${baseUrl}/api/state`, { headers: { authorization: `Bearer ${token}` } });
    const state = await stateResponse.json();
    const first = state.materials.find((material) => material.id === "M-RW-2207");
    const second = state.materials.find((material) => material.id === "M-SP-90");

    const createTaskResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        renoldPo: "RNL-45902",
        supplierId: "S-SHINELINK",
        plannedInspectionDate: "2026-07-17",
        materialLines: [
          { materialId: first.id, quantity: 12 },
          { materialId: second.id, quantity: 6 },
        ],
      }),
    });

    assert.equal(createTaskResponse.status, 201);
    const created = await createTaskResponse.json();
    assert.equal(created.task.materialLines.length, 2);
    assert.equal(created.task.materialLines[0].partNo, first.partNo);
    assert.equal(created.task.materialLines[0].customerDrawingNo, first.customerDrawingNo);
    assert.equal(created.task.materialLines[0].supplierUnitPrice, first.supplierUnitPrice);
    assert.equal(created.task.materialLines[0].lineAmount, first.supplierUnitPrice * 12);
    assert.equal(created.task.materialLines[0].currency, "CNY");
    assert.equal(created.task.currency, "CNY");
    assert.equal(created.task.productName, "Chain Wheel +1");
    assert.equal(created.task.quantity, 18);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("statistics endpoint returns monthly and supplier-year summaries", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "yuling.wang@kas.group");
    const response = await fetch(`${baseUrl}/api/stats?month=2026-06&supplierId=S-SHINELINK&year=2026`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    const stats = await response.json();
    assert.equal(stats.monthly.month, "2026-06");
    assert.equal(stats.supplierYear.supplierName, "Shinelink");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("admin can add and edit protected master data records", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const supplierResponse = await fetch(`${baseUrl}/api/master-data/suppliers`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Suzhou QA Parts", region: "Jiangsu", contact: "Ms. Zhao", phone: "13800000000", email: "qa@suzhou.example", address: "Suzhou" }),
    });
    assert.equal(supplierResponse.status, 201);
    const { record: supplier } = await supplierResponse.json();
    assert.equal(supplier.id.startsWith("S-"), true);

    const supplierUpdate = await fetch(`${baseUrl}/api/master-data/suppliers/${supplier.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ contact: "Mr. Zhao", email: "new@suzhou.example" }),
    });
    assert.equal(supplierUpdate.status, 200);
    const updatedSupplier = await supplierUpdate.json();
    assert.equal(updatedSupplier.record.contact, "Mr. Zhao");
    assert.equal(updatedSupplier.record.email, "new@suzhou.example");

    const inspectorResponse = await fetch(`${baseUrl}/api/master-data/inspectors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "New Inspector", position: "质量专员", email: "inspector@kas.group", mobile: "13900000000", userId: "" }),
    });
    assert.equal(inspectorResponse.status, 201);
    const { record: inspector } = await inspectorResponse.json();
    assert.equal(inspector.id.startsWith("I-"), true);
    assert.equal(inspector.position, "质量专员");
    assert.equal(inspector.email, "inspector@kas.group");

    const userResponse = await fetch(`${baseUrl}/api/master-data/users`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ username: "new.user@kas.group", name: "New User", title: "项目专员", role: "coordinator", password: "654321" }),
    });
    assert.equal(userResponse.status, 201);
    const { record: user } = await userResponse.json();
    assert.equal(user.password, undefined);
    assert.equal(user.username, "new.user@kas.group");

    const newLogin = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "new.user@kas.group", password: "654321" }),
    });
    assert.equal(newLogin.status, 200);

    const stateResponse = await fetch(`${baseUrl}/api/state`, { headers: { authorization: `Bearer ${token}` } });
    const state = await stateResponse.json();
    assert.equal(state.suppliers.some((item) => item.name === "Suzhou QA Parts" && item.contact === "Mr. Zhao"), true);
    assert.equal(state.inspectors.some((item) => item.name === "New Inspector"), true);
    assert.equal(state.users.some((item) => item.username === "new.user@kas.group"), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("non-admin can add suppliers but cannot edit locked master data", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "yuling.wang@kas.group");
    const stateBeforeResponse = await fetch(`${baseUrl}/api/state`, { headers: { authorization: `Bearer ${token}` } });
    const stateBefore = await stateBeforeResponse.json();
    assert.equal(stateBefore.users.length, 0);

    const supplierResponse = await fetch(`${baseUrl}/api/master-data/suppliers`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Ningbo Added Supplier", region: "Zhejiang", contact: "Ms. Sun", email: "sun@ningbo.example" }),
    });
    assert.equal(supplierResponse.status, 201);
    const { record: supplier } = await supplierResponse.json();

    const supplierUpdate = await fetch(`${baseUrl}/api/master-data/suppliers/${supplier.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ contact: "Locked Edit" }),
    });
    assert.equal(supplierUpdate.status, 403);

    const inspectorResponse = await fetch(`${baseUrl}/api/master-data/inspectors`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Blocked Inspector", region: "Jiangsu" }),
    });
    assert.equal(inspectorResponse.status, 403);

    const userResponse = await fetch(`${baseUrl}/api/master-data/users`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ username: "blocked@kas.group", name: "Blocked", role: "coordinator" }),
    });
    assert.equal(userResponse.status, 403);

    const taskResponse = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        renoldPo: "RNL-45903",
        supplierId: supplier.id,
        productName: "临时录入产品",
        plannedInspectionDate: "2026-07-18",
      }),
    });
    assert.equal(taskResponse.status, 201);
    assert.equal((await taskResponse.json()).task.supplierId, supplier.id);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("task detail updates are separated between quality and commercial roles", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token: qualityToken } = await login(baseUrl, "hongqun.xi@kas.group");
    const { token: projectToken } = await login(baseUrl, "yuling.wang@kas.group");

    const qualityResponse = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${qualityToken}`, "content-type": "application/json" },
      body: JSON.stringify({ result: "通过", reportStatus: "编写中", reportNo: "QA-2026-0624-01" }),
    });
    assert.equal(qualityResponse.status, 200);
    assert.equal((await qualityResponse.json()).task.reportStatus, "编写中");

    const blockedQualityResponse = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${qualityToken}`, "content-type": "application/json" },
      body: JSON.stringify({ billingStatus: "已计费" }),
    });
    assert.equal(blockedQualityResponse.status, 403);

    const commercialResponse = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${projectToken}`, "content-type": "application/json" },
      body: JSON.stringify({ billingStatus: "已计费", invoiceNo: "INV-0624", paymentDate: "" }),
    });
    assert.equal(commercialResponse.status, 200);
    assert.equal((await commercialResponse.json()).task.invoiceNo, "INV-0624");

    const blockedCommercialResponse = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${projectToken}`, "content-type": "application/json" },
      body: JSON.stringify({ result: "不通过" }),
    });
    assert.equal(blockedCommercialResponse.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("admin can update quality report and commercial timeline fields", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const response = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        customerExpectedDeliveryDate: "2026-08-30",
        supplierConfirmedShipDate: "2026-08-20",
        reportStatus: "已上传",
        documents: [
          { type: "完整检验报告", name: "QA-2026-0624-01.pdf", uploaded: true, url: "https://example.com/report.pdf" },
        ],
      }),
    });
    assert.equal(response.status, 200);
    const { task } = await response.json();
    assert.equal(task.customerExpectedDeliveryDate, "2026-08-30");
    assert.equal(task.supplierConfirmedShipDate, "2026-08-20");
    assert.equal(task.documents.some((doc) => doc.type === "完整检验报告" && doc.uploaded), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("order version updates keep operation history and reinspection plan", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const response = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        orderVersion: "V2",
        orderVersionNote: "客户更新交期和数量",
        customerDecision: "需要复检/返工",
        reinspectionPlannedDate: "2026-07-10",
        reinspectionNote: "供应商整改后安排复检",
      }),
    });
    assert.equal(response.status, 200);
    const { task } = await response.json();
    assert.equal(task.orderVersion, "V2");
    assert.equal(task.orderVersionHistory.length, 1);
    assert.equal(task.orderVersionHistory[0].version, "V2");
    assert.equal(task.reinspectionPlannedDate, "2026-07-10");
    assert.equal(task.status, "待复检");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("order summary updates keep modification history", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const response = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        orderDate: "2026-06-08",
        customerExpectedDeliveryDate: "2026-08-31",
        supplierConfirmedShipDate: "2026-08-22",
        orderVersionNote: "更新订单物料明细日期",
      }),
    });
    assert.equal(response.status, 200);
    const { task } = await response.json();
    assert.equal(task.orderDate, "2026-06-08");
    assert.equal(task.customerExpectedDeliveryDate, "2026-08-31");
    assert.equal(task.supplierConfirmedShipDate, "2026-08-22");
    assert.equal(task.orderVersionHistory.length, 1);
    assert.equal(task.orderVersion, "V2");
    assert.equal(task.orderVersionHistory[0].note, "更新订单物料明细日期");
    assert.equal(task.orderVersionHistory[0].changes.includes("下单时间"), true);
    assert.equal(task.orderVersionHistory[0].changes.includes("客户期望交货时间"), true);
    assert.equal(task.orderVersionHistory[0].changes.includes("供应商承诺交货时间"), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("order material lines can update quantity price and add material with history", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const stateResponse = await fetch(`${baseUrl}/api/state`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const state = await stateResponse.json();
    const task = state.tasks.find((item) => item.id === "REN-QA-2026-001");
    const extra = state.materials.find((item) => item.supplierId === task.supplierId && !task.materialLines.some((line) => line.materialId === item.id));
    const changedQuantity = Number(task.materialLines[0].quantity || 0) + 1;
    const response = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        materialLines: [
          { ...task.materialLines[0], quantity: changedQuantity, supplierUnitPrice: 20 },
          { materialId: extra.id, quantity: 5, supplierUnitPrice: 33 },
        ],
        orderVersionNote: "修改数量单价并新增品种",
      }),
    });
    assert.equal(response.status, 200);
    const { task: updated } = await response.json();
    assert.equal(updated.materialLines.length, 2);
    assert.equal(updated.materialLines[0].quantity, changedQuantity);
    assert.equal(updated.materialLines[0].supplierUnitPrice, 20);
    assert.equal(updated.materialLines[0].lineAmount, changedQuantity * 20);
    assert.equal(updated.materialLines[1].materialId, extra.id);
    assert.equal(updated.quantity, changedQuantity + 5);
    assert.equal(updated.orderVersion, "V2");
    assert.equal(updated.orderVersionHistory[0].note, "修改数量单价并新增品种");
    assert.equal(updated.orderVersionHistory[0].changes.includes(`数量 ${task.materialLines[0].quantity} → ${changedQuantity}`), true);
    assert.equal(updated.orderVersionHistory[0].changes.includes("单价 ¥0 → ¥20"), true);
    assert.equal(updated.orderVersionHistory[0].changes.includes("新增品种"), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("order material update rejects materials from another supplier", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const stateResponse = await fetch(`${baseUrl}/api/state`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const state = await stateResponse.json();
    const task = state.tasks.find((item) => item.id === "REN-QA-2026-001");
    const otherSupplierMaterial = state.materials.find((item) => item.supplierId !== task.supplierId);
    const response = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        materialLines: [
          ...task.materialLines,
          { materialId: otherSupplierMaterial.id, quantity: 1, supplierUnitPrice: otherSupplierMaterial.supplierUnitPrice },
        ],
      }),
    });

    assert.equal(response.status, 400);
    const error = await response.json();
    assert.equal(error.error, "INVALID_TASK");
    assert.equal(error.message.includes("供应商"), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test("release decision clears reinspection fields", async () => {
  const { dir, server, baseUrl } = await startTestServer();
  try {
    const { token } = await login(baseUrl, "norris.you@kas.group");
    const response = await fetch(`${baseUrl}/api/tasks/REN-QA-2026-001`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        customerDecision: "放行",
        reinspectionPlannedDate: "2026-07-10",
        reinspectionNote: "不应保留",
        reinspectionMaterialIds: ["M-RW-2207"],
        reinspectionReports: [{ materialId: "M-RW-2207", name: "recheck.pdf" }],
      }),
    });
    assert.equal(response.status, 200);
    const { task } = await response.json();
    assert.equal(task.customerDecision, "放行");
    assert.equal(task.reinspectionPlannedDate, "");
    assert.equal(task.reinspectionNote, "");
    assert.deepEqual(task.reinspectionMaterialIds, []);
    assert.deepEqual(task.reinspectionReports, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});


