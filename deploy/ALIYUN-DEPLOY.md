# 阿里云轻量应用服务器部署说明

## 1. 服务器要求

- 系统：Ubuntu 22.04/24.04、Debian、CentOS、Alibaba Cloud Linux 均可。
- 安全组/防火墙：开放 `80` 端口。以后绑定 HTTPS 时再开放 `443`。
- 推荐先用服务器公网 IP 访问，确认稳定后再绑定域名。

## 2. 上传项目

把整个 `third-party-inspection-erp-prototype` 文件夹上传到服务器，例如：

```text
/root/third-party-inspection-erp-prototype
```

可选方式：

- 阿里云控制台远程连接/Workbench 的文件上传
- 本机 `scp`
- 宝塔/其他面板的文件管理器

## 3. 执行部署

在服务器终端进入项目目录：

```bash
cd /root/third-party-inspection-erp-prototype
sudo bash deploy/alicloud-install.sh
```

如果已经有域名，例如 `qa.example.com`：

```bash
cd /root/third-party-inspection-erp-prototype
sudo SERVER_NAME=qa.example.com bash deploy/alicloud-install.sh
```

## 4. 验证

```bash
curl http://127.0.0.1:4175/api/health
systemctl status inspection-erp
systemctl status nginx
```

浏览器访问：

```text
http://服务器公网IP
```

## 5. 常用运维命令

```bash
sudo systemctl restart inspection-erp
sudo journalctl -u inspection-erp -f
sudo nginx -t
sudo systemctl restart nginx
```

## 6. 数据位置

正式数据文件在：

```text
/var/lib/inspection-erp/database.json
```

建议每天备份这个文件。

