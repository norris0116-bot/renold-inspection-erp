# RENOLD 第三方质检 ERP 网页原型

这是一个面向第三方质检业务的本地网页 ERP 原型，核心围绕每一次检验任务管理：

- RENOLD PO 和供应商信息
- 客户图纸、供应商图纸、QCP、报告和照片附件状态
- 检验预约、前一周通知、现场检验、报告发送
- 检验结果摘要和完整报告归档
- 月度计费、开票和收款
- 本月供应商检验统计和供应商年度状态

## 运行

在 `C:\Users\norri\Documents\SuperbuS` 下运行：

```powershell
& 'C:\Users\norri\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' outputs/third-party-inspection-erp-prototype/server.mjs
```

然后访问：

```text
http://localhost:4175
```

## 人员账号

- norris.you@kas.group / 123456（项目经理）
- hongqun.xi@kas.group / 123456（质量经理）
- junhao.wu@kas.group / 123456（质量专员）
- qi.jiang@kas.group / 123456（质量专员）
- yuling.wang@kas.group / 123456（项目专员）

## 数据保存

多人试用时，数据保存在：

```text
outputs/third-party-inspection-erp-prototype/data/database.json
```

管理员可以在系统里重置演示数据。
