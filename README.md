# سامانه جامع اتوماسیون اداری، گردش کار فروش و پیام‌رسان سازمانی

یک وب‌اپلیکیشن کامل و آماده استقرار با رابط کاربری راست‌به‌چپ (RTL) فارسی برای مدیریت ۸ مرحله‌ای فروش تا انبار، امضای دیجیتال مشتری، ارسال پیامک، پیام‌رسان لحظه‌ای سازمانی (Socket.io)، ثبت‌نام کاربران و پنل مدیریت داینامیک (CMS).

---

## حساب‌های پیش‌فرض (راه‌اندازی اولیه)
- **مدیر سیستم (Admin):** نام کاربری `admin` / رمز عبور `admin123`
- **کارشناس فروش:** `sales1` / `123456` (`09120000001`)
- **مدیر فروش:** `manager1` / `123456` (`09120000002`)
- **واحد مالی:** `finance1` / `123456` (`09120000003`)
- **کاربر مجاز ارسال به انبار:** `dispatcher1` / `123456` (`09120000004`)
- **سرپرست انبار:** `warehouse1` / `123456` (`09120000005`)

> **نکته امنیتی:** پس از اولین ورود در محیط عملیاتی، رمز عبور تمام کاربران را از بخش **پنل مدیریت (CMS) > کاربران و دسترسی‌ها** تغییر دهید و در بخش **مشخصات سامانه** نام شرکت و عنوان سامانه را شخصی‌سازی کنید.

---

## راهنمای نصب دقیق روی سرور Ubuntu (22.04 / 24.04)

### ۱. آپدیت سرور و نصب پیش‌نیازها
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl build-essential python3 nginx ufw
```

### ۲. نصب Node.js نسخه ۲۲ (الزامی)
این پروژه سرور TypeScript را مستقیم با **Node.js 22** اجرا می‌کند؛ بنابراین حتماً نسخه ۲۲ را نصب کنید:
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```
*(خروجی باید `v22.x` باشد.)*

### ۳. دریافت پروژه از گیت‌هاب
```bash
sudo mkdir -p /var/www
sudo chown -R $USER:$USER /var/www
cd /var/www
git clone https://github.com/irit667198-stack/Automation.git office-automation
cd /var/www/office-automation
```
> اگر مخزن شما **Private** است:
> - در گیت‌هاب یک **Personal Access Token (classic)** با دسترسی `repo` از مسیر `https://github.com/settings/tokens` بسازید.
> - قبل از `git clone` دستور `git config --global credential.helper store` را بزنید و هنگام درخواست رمز، توکن `ghp_...` را وارد کنید.

### ۴. تنظیم فایل `.env`
یک کلید تصادفی قدرتمند برای JWT بسازید و فایل `.env` را تنظیم کنید:
```bash
cp .env.example .env
openssl rand -hex 32
nano .env
```
مقادیر فایل `.env` را به شکل زیر پر کنید:
```env
PORT=3000
APP_BASE_URL=https://your-domain.ir
JWT_SECRET=رشته_تصادفی_تولیدشده_با_openssl
```
> **مهم:** مقدار `APP_BASE_URL` در پیامک لینک امضای مشتری قرار می‌گیرد؛ حتماً دامنه یا IP واقعی سرور را همراه با `https://` یا `http://` وارد کنید.

### ۵. نصب وابستگی‌ها، بیلد و تست اولیه
در فایل `.npmrc` پروژه مقدار `legacy-peer-deps=true` قرار داده شده تا نصب بدون خطای تداخل نسخه‌های `vite` و `esbuild` انجام شود؛ با این حال برای اطمینان از دستور زیر استفاده کنید:
```bash
cd /var/www/office-automation
npm install --legacy-peer-deps
npm run build
```
برای تست اجرا:
```bash
npm run start
```
در صورت دیدن پیام `[SERVER] Unified Persian Office Automation running on http://0.0.0.0:3000` با کلیدهای `Ctrl + C` متوقف کنید.

### ۶. اجرای دائمی در پس‌زمینه با PM2
```bash
sudo npm install -g pm2
pm2 start "npm run start" --name office-automation
pm2 save
pm2 startup
```
> دستور `sudo env PATH=...` که در خروجی `pm2 startup` نمایش داده می‌شود را کپی و اجرا کنید تا پس از ریستارت سرور، سامانه خودکار بالا بیاید.

### ۷. تنظیم Nginx (با پشتیبانی آپلود فایل و WebSocket)
```bash
sudo nano /etc/nginx/sites-available/office-automation
```
محتوای زیر را داخل فایل قرار دهید (`your-domain.ir` را جایگزین کنید):
```nginx
server {
    listen 80;
    server_name your-domain.ir www.your-domain.ir;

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
        proxy_read_timeout 86400;
    }
}
```
سپس سایت را فعال و Nginx را ری‌لود کنید:
```bash
sudo ln -s /etc/nginx/sites-available/office-automation /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

### ۸. فعال‌سازی HTTPS (SSL رایگان) و فایروال
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.ir

sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

---

## نحوه به‌روزرسانی برنامه روی سرور Ubuntu (پس از پوش به گیت‌هاب)

هر زمان تغییرات جدیدی روی گیت‌هاب قرار دادید، روی سرور این دستورات را به ترتیب بزنید (اطلاعات دیتابیس در `data/` و فایل‌ها در `uploads/` حفظ می‌شوند):
```bash
cd /var/www/office-automation
git pull origin main
npm install --legacy-peer-deps
npm run build
pm2 restart office-automation
```

---

## نکات فنی و بکاپ‌گیری
- **پایگاه داده:** از `better-sqlite3` در مسیر `data/app.db` استفاده می‌شود و در صورت نبود باینری نیتیو به‌طور خودکار به `data/db.json` سوئیچ می‌کند.
- **ذخیره‌سازی فایل‌ها:** فایل‌های PDF پیش‌فاکتور، فاکتور نهایی، پیوست پیام‌رسان و تصاویر امضای مشتری در پوشه `uploads/` نگهداری می‌شوند.
- **بکاپ روزانه:** کافی است از دو پوشه `data/` و `uploads/` و فایل `.env` نسخه پشتیبان تهیه کنید.
