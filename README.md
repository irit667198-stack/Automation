# سامانه جامع اتوماسیون اداری، گردش کار فروش و پیام‌رسان سازمانی

یک وب‌اپلیکیشن کامل و آماده استقرار با رابط کاربری راست‌به‌چپ (RTL) فارسی برای مدیریت ۸ مرحله‌ای فروش تا انبار، امضای دیجیتال مشتری، ارسال پیامک، پیام‌رسان لحظه‌ای سازمانی (Socket.io) و پنل مدیریت داینامیک (CMS).

## حساب‌های پیش‌فرض (راه‌اندازی اولیه)
- **مدیر سیستم (Admin):** نام کاربری `admin` / رمز عبور `admin123`
- **کارشناس فروش:** `sales1` / `123456` (`09120000001`)
- **مدیر فروش:** `manager1` / `123456` (`09120000002`)
- **واحد مالی:** `finance1` / `123456` (`09120000003`)
- **کاربر مجاز ارسال به انبار:** `dispatcher1` / `123456` (`09120000004`)
- **سرپرست انبار:** `warehouse1` / `123456` (`09120000005`)

> **نکته امنیتی:** پس از اولین ورود در محیط عملیاتی، رمز عبور تمام کاربران را از بخش «پنل مدیریت > کاربران و دسترسی‌ها» تغییر دهید.

---

## راهنمای استقرار روی سرور Ubuntu (تک‌پورت آماده Nginx)

### ۱. پیش‌نیازها روی اوبونتو
```bash
sudo apt update && sudo apt install -y curl build-essential python3 nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

### ۲. نصب وابستگی‌ها و ساخت نسخه نهایی
```bash
cd /var/www/office-automation
cp .env.example .env
# فایل .env را ویرایش کرده و APP_BASE_URL و یک JWT_SECRET تصادفی قدرتمند تنظیم کنید
nano .env

npm install
npm run build
```

### ۳. اجرا با PM2 (پورت واحد ۳۰۰۰)
```bash
sudo npm install -g pm2
pm2 start "npm run start" --name office-automation
pm2 save
pm2 startup
```

### ۴. تنظیم Nginx به عنوان Reverse Proxy (با پشتیبانی WebSocket برای پیام‌رسان)
```nginx
server {
    listen 80;
    server_name your-domain.ir;

    client_max_body_size 25M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/office-automation /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

---

## نکات فنی
- **پایگاه داده:** از `better-sqlite3` در مسیر `data/app.db` استفاده می‌شود و در صورت عدم دسترس بودن باینری نیتیو، به‌طور خودکار به فایل JSON پایدار در `data/db.json` سوئیچ می‌کند.
- **ذخیره‌سازی فایل‌ها:** پیش‌فاکتورها، فاکتورهای نهایی، فایل‌های پیام‌رسان و تصاویر امضای دیجیتال مشتریان در پوشه `uploads/` ذخیره می‌شوند.
