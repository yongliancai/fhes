# 老師端主機：主人操作步驟（第 2 階段，只放合成資料）

這份由主人親手在主機上執行。AI 不連線、不登入這台主機，也看不到任何金鑰。範例檔都在 `deploy/`。

**這個階段做完的樣子**：主機上多一個獨立程式，只有你電腦上的「試用網頁」連得到，裡面只有假資料。正式網頁不會出現主機功能；唯一的改變是登入時的內部檢查碼換了產生方式，所以合併後要先做下面的登入檢查。

**還不可以做**：放真實學生資料、把老師的真實帳號加進名單、改正式網頁的設定。那是第 3 階段，要你另外核准。

全部約 1.5～2 小時。每一步都有「應該看到」；不一樣就停下來，把畫面文字（不含金鑰）貼給 AI。

---

## 合併後先做：確認正式網頁能登入（5 分鐘）

這次改了登入程式：Google 登入用的一次性檢查碼（nonce）改成由雜湊產生。主機網址留空時也會用到，所有老師都受影響。自動測試用的是模擬的 Google，所以合併、正式網頁更新後，請先用 **Chrome** 開正式網頁，各做一次：

- [ ] 用平常的帳號登入：進得去，班級資料都在
- [ ] 按「切換帳號」：出現 Google 的帳號選擇畫面，能換成另一個帳號（例如測試帳號），看不到前一個帳號的班級
- [ ] 再切換回平常的帳號：班級資料都在

任何一項不對就先不要做後面的步驟，把畫面文字貼給 AI；需要時退回這次合併，老師電腦裡的資料不受影響。

## 0. 開始前（10 分鐘）

- [ ] 選放學後的時間。第 2 步會讓主機忙約 1 分鐘。
- [ ] 在 Hostinger 後台建立一份快照（出事時整台退回用）。
- [ ] 準備一個**專門測試用的 Google 帳號**，不要用你平常的老師帳號。
- [ ] DNS 新增一筆 A 紀錄：`fhes-api.haobantech.com` → 主機 IP（和 `fhes.haobantech.com` 相同）。想用別的名稱也可以，下面一起換掉。
- [ ] 準備兩個離線保存金鑰的地方（例如密碼管理工具＋紙本）。
- [ ] 用 SSH 登入主機，不要用網頁版終端機輸入金鑰。

檢查主機現況：

```sh
free -m; df -h /; ss -ltn | grep 8791; systemctl --version | head -1; ls /srv/fhes-student/node/bin/node
```

應該看到：可用記憶體 700 MB 以上、磁碟可用 5 GB 以上、`8791` 那行**沒有**輸出、systemd 版本 249 以上、最後列出 node 的路徑。

## 1. 系統帳號與程式（15 分鐘）

把 `<版本>` 換成 AI 回報的合併後版本代號（commit）。

```sh
sudo useradd --system --create-home --home-dir /srv/fhes-teacher --shell /usr/sbin/nologin fhes-teacher
sudo chmod 750 /srv/fhes-teacher
sudo -u fhes-teacher mkdir -p /srv/fhes-teacher/data /srv/fhes-teacher/backups /srv/fhes-teacher/secrets
sudo chmod 700 /srv/fhes-teacher/data /srv/fhes-teacher/backups /srv/fhes-teacher/secrets
sudo cp -r /srv/fhes-student/node /srv/fhes-teacher/node && sudo chown -R fhes-teacher:fhes-teacher /srv/fhes-teacher/node
cd /srv/fhes-teacher
sudo -u fhes-teacher git clone https://github.com/yongliancai/fhes /srv/fhes-teacher/app
sudo -u fhes-teacher git -C /srv/fhes-teacher/app checkout --detach <版本>
cd /srv/fhes-teacher/app && sudo -u fhes-teacher env PATH=/srv/fhes-teacher/node/bin:$PATH npm ci --omit=dev
/srv/fhes-teacher/node/bin/node -v
```

應該看到：`npm ci` 沒有紅色錯誤，最後一行是 `v22.` 開頭。

## 2. 演練：速度與備份還原（5 分鐘）

使用臨時資料與臨時金鑰，不碰任何正式資料，跑完會自己刪除。

```sh
cd /srv/fhes-teacher/app && sudo -u fhes-teacher /srv/fhes-teacher/node/bin/node scripts/teacher-store-drill.mjs
```

應該看到：4 行 `PASS`，最後是「全部通過」。

請把整段結果貼給 AI。有 `FAIL` 就停在這裡，不要繼續安裝。

> 「30 人同時登入」是在主機內部量的，不含你到印度的網路時間。實際感受在第 8 步確認。

## 3. 設定檔（10 分鐘）

```sh
cd /srv/fhes-teacher/app
sudo -u fhes-teacher cp deploy/fhes-teacher.env.example /srv/fhes-teacher/fhes-teacher.env
sudo -u fhes-teacher cp deploy/fhes-teacher-backup.env.example /srv/fhes-teacher/backup.env
sudo chmod 600 /srv/fhes-teacher/fhes-teacher.env /srv/fhes-teacher/backup.env
/srv/fhes-teacher/node/bin/node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
sudo -u fhes-teacher nano /srv/fhes-teacher/fhes-teacher.env
```

在 nano 裡只改兩項，其他不動：

| 項目 | 填什麼 |
|---|---|
| `FHES_TEACHER_STORE_ALLOW` | 測試用 Google 帳號的完整 Email |
| `FHES_IP_SALT` | 上面指令印出的那串亂數 |

**資料金鑰不要寫進任何檔案**。程式只認名稱：設定裡有 `FHES_TEACHER_…KEY…` 這種名稱（例如 `FHES_TEACHER_DATA_KEY`）才會拒絕啟動。用別的名稱、寫在註解或其他檔案裡，程式不會發現，要靠你自己不寫。

## 4. 安裝服務（10 分鐘）

```sh
cd /srv/fhes-teacher/app
sudo cp deploy/fhes-teacher.service.example /etc/systemd/system/fhes-teacher.service
sudo cp deploy/fhes-teacher-backup.service.example /etc/systemd/system/fhes-teacher-backup.service
sudo cp deploy/fhes-teacher-backup.timer.example /etc/systemd/system/fhes-teacher-backup.timer
sudo systemd-analyze verify /etc/systemd/system/fhes-teacher.service /etc/systemd/system/fhes-teacher-backup.timer
sudo systemctl daemon-reload
sudo systemctl enable --now fhes-teacher
systemctl is-active fhes-teacher
curl -s http://127.0.0.1:8791/api/health
sudo ls -ld /run/fhes-teacher
sudo ls -l /run/fhes-teacher/unlock.sock
```

應該看到：

- `active`
- `{"ok":true,"unlocked":false}`（上鎖狀態是正常的）。服務剛啟動要幾秒才會回應；`curl` 沒有輸出時，等 3～5 秒再執行一次，還是沒有才看下面的原因
- `/run/fhes-teacher` 是 `drwx------`、`unlock.sock` 是 `srw-------`，擁有者都是 `fhes-teacher`

沒有啟動時看原因：`sudo journalctl -u fhes-teacher -n 30 --no-pager`

## 5. 網址與 HTTPS（20 分鐘）

1. CloudPanel → Add Site → **Reverse Proxy**：網域 `fhes-api.haobantech.com`，目標 `http://127.0.0.1:8791`。
2. 該網站 → SSL/TLS → 申請 Let's Encrypt 憑證。
3. 該網站 → Vhost。**先把原本內容整份複製存到自己電腦**，再照 `deploy/nginx-fhes-teacher.conf.example`：
   - 【A】兩行貼到最上面
   - 【B】取代原本的 `location / { … }`
   - 刪掉原本的 `add_header Cache-Control no-transform;`
   - 確認整份沒有 `$proxy_add_x_forwarded_for`
4. 存檔後檢查：

```sh
sudo nginx -t
curl -s https://fhes-api.haobantech.com/api/health
curl -s -o /dev/null -w "%{http_code}\n" -H "Origin: https://example.com" https://fhes-api.haobantech.com/api/store/manifest
curl -sI https://fhes-api.haobantech.com/api/health | grep -iE "strict-transport|x-frame|referrer"
curl -s -o /dev/null -w "%{http_code}\n" https://fhes.haobantech.com/student.html
```

應該看到：`syntax is ok`、`{"ok":true,"unlocked":false}`、`403`（別的網站被擋）、三個標頭**各只有一行**、學生網站仍是 `200`。

## 6. 資料金鑰：產生與輸入（10 分鐘）

產生一次就好。**這一步的畫面不要截圖、不要貼給任何人或 AI。**

```sh
cd /srv/fhes-teacher/app && sudo -u fhes-teacher /srv/fhes-teacher/node/bin/node server/teacher/admin.mjs keygen
```

1. 把印出的 64 個字元存到兩個離線地方。**遺失的話，主機資料與備份都救不回來。**
2. 關掉這個 SSH 視窗再重新登入，清掉畫面上的金鑰。
3. 輸入金鑰（打字或貼上時不會顯示）：

```sh
cd /srv/fhes-teacher/app && sudo -u fhes-teacher env FHES_TEACHER_UNLOCK_PATH=/run/fhes-teacher/unlock.sock /srv/fhes-teacher/node/bin/node server/teacher/admin.mjs unlock
curl -s https://fhes-api.haobantech.com/api/health
```

應該看到：`已解鎖。這是第一次使用，之後都要用同一把金鑰。`，然後 `"unlocked":true`。

**之後每次主機或服務重新啟動，都要再做一次第 3 點。** 沒輸入之前老師照常上課，修改留在自己電腦，解鎖後自動補上。

## 7. 備份（10 分鐘）

備份金鑰和資料金鑰是**不同的兩把**。

```sh
cd /srv/fhes-teacher/app
sudo -u fhes-teacher /srv/fhes-teacher/node/bin/node server/backup.mjs keygen /srv/fhes-teacher/secrets/backup.key
sudo cat /srv/fhes-teacher/secrets/backup.key
sudo systemctl enable --now fhes-teacher-backup.timer
sudo systemctl start fhes-teacher-backup.service
sudo journalctl -u fhes-teacher-backup -n 5 --no-pager
systemctl list-timers fhes-teacher-backup.timer --no-pager
sudo ls -l /srv/fhes-teacher/backups
```

- `cat` 印出的內容同樣存到兩個離線地方，不要截圖。存好後**關掉這個 SSH 視窗再重新登入**，清掉畫面上的金鑰。
- 應該看到：`備份完成：fhes-teacher-….db.enc`（「班級成員資格 0 筆」是正常的，那是學生系統的欄位）、下次執行時間、一個 `.db.enc` 檔。
- 之後每天 03:30、上課日再加 12:40 自動備份，保留 30 天。
- **異地備份**：第 2 階段每週手動抓一次到自己電腦就夠。第 3 階段前要決定固定的存放地點（檔案已加密，但金鑰不可以放在同一處）。

## 8. 從你的電腦試用（20 分鐘）

在自己電腦的 fhes 專案資料夾（main 最新版）：

```sh
npm ci
npm run serve -- --teacher-store=https://fhes-api.haobantech.com
```

開 `http://localhost:8765`（不要用 127.0.0.1）。這個試用網頁不會連到正式的學生系統。

- [ ] 用**測試帳號**登入，「載入備份」選 `tests/fixtures/backup-v5.1.json`（假資料）
- [ ] 右上角「僅存本機」→「自己的主機」→「登入主機」→「開始用主機同步」，狀態變成「已同步」
- [ ] 加一分，幾秒內回到「已同步」
- [ ] 另一台電腦（或另一個瀏覽器設定檔）同樣操作：看得到同一個班級，姓名顯示「N號」。若出現「lastSettledDate」要你選，按「用雲端的」
- [ ] 兩台各改一筆不同資料，兩邊都看得到
- [ ] 用不在名單的帳號登入：主機拒絕
- [ ] 主機上執行 `sudo systemctl restart fhes-teacher`：網頁顯示尚未解鎖或等待同步，修改不會消失；照第 6 步重新輸入金鑰、必要時重新登入主機後補上

## 9. 還原演練（15 分鐘）

先記下網頁上的班級與分數，然後：

```sh
sudo systemctl start fhes-teacher-backup.service
sudo ls -t /srv/fhes-teacher/backups | head -1
```

記下檔名，**回網頁再加一分**，等「已同步」，再還原（把 `<檔名>` 換掉）：

```sh
sudo systemctl stop fhes-teacher
sudo -u fhes-teacher mkdir -m 700 /srv/fhes-teacher/data/before-restore
sudo -u fhes-teacher sh -c 'mv /srv/fhes-teacher/data/teacher.db* /srv/fhes-teacher/data/before-restore/'
cd /srv/fhes-teacher/app
sudo -u fhes-teacher /srv/fhes-teacher/node/bin/node --env-file=/srv/fhes-teacher/backup.env server/backup.mjs restore /srv/fhes-teacher/backups/<檔名> /srv/fhes-teacher/data/teacher.db
sudo systemctl start fhes-teacher
```

再做一次第 6 步第 3 點（輸入同一把金鑰），然後在網頁重新登入主機：

- [ ] 網頁顯示「主機的資料比這台電腦上次同步時還舊」並停止同步。**這是正確的**，舊備份不會蓋掉你剛加的分數
- [ ] 在資料最新的那一台按「用這台電腦的資料補回主機」→ 回到「已同步」，分數正確
- [ ] 其他電腦若仍顯示同樣訊息：按「停止使用主機」，再按「開始用主機同步」

確認沒問題後才刪除舊檔：`sudo rm -r /srv/fhes-teacher/data/before-restore`

## 10. 退回

由輕到重。每一種都不影響正式網頁、學生系統與 Google 試算表。

| 情況 | 做法 |
|---|---|
| 不想試了 | 在網頁按「停止使用主機」，關掉本機的試用網頁 |
| 先停服務，資料留著 | `sudo systemctl disable --now fhes-teacher fhes-teacher-backup.timer` |
| 某個帳號要停權 | `cd /srv/fhes-teacher/app && sudo -u fhes-teacher env FHES_TEACHER_DB_PATH=/srv/fhes-teacher/data/teacher.db /srv/fhes-teacher/node/bin/node server/teacher/admin.mjs list`，再把 `list` 換成 `suspend <老師代號>` |
| 新版程式有問題 | 停服務 → `sudo -u fhes-teacher git -C /srv/fhes-teacher/app checkout --detach <上一版>` → 第 1 步的 `npm ci` → 啟動 → 輸入金鑰。舊程式說資料庫比較新時，要同時還原升級前的備份（第 9 步） |
| 資料庫壞了 | 第 9 步的還原 |
| 完全移除 | 先停服務和備份排程：`sudo systemctl disable --now fhes-teacher fhes-teacher-backup.timer`；CloudPanel 刪除 `fhes-api` 網站；`sudo rm /etc/systemd/system/fhes-teacher*`、`sudo systemctl daemon-reload`；最後 `sudo userdel fhes-teacher`、`sudo rm -r /srv/fhes-teacher`（資料與備份一起消失，無法復原；確定不需要才執行）；刪掉 DNS 紀錄 |
| 影響到其他網站 | 先停服務，把第 5 步存的 Vhost 原文貼回；仍不行才用 Hostinger 快照整台退回（其他網站也會回到快照時間） |

## 11. 平常要注意

- **更新程式**：先手動備份一次，再停服務 → 換版本 → `npm ci` → 啟動 → 輸入金鑰 → 看 `/api/health`。
- **忘記金鑰**：無法還原。停服務，把資料庫改名保留，產生新金鑰，再由老師電腦補回資料。
- **老師電腦遺失**：在另一台撤銷裝置，**並且**到 Google 帳戶登出那台、改密碼；必要時停權。只撤銷裝置不夠，因為對方仍可能以新裝置登入。
- **永久刪除**：主機上的資料立刻消失，但加密備份最多再留 30 天，Hostinger 每週備份依它自己的期限消失。
- **不要設定 `FHES_LOG`**；nginx 的存取紀錄會有老師的 IP，請確認有定期刪除。

## 12. 第 2 階段通過條件（回報給 AI）

- [ ] 第 2 步演練 4 項 PASS（貼結果）
- [ ] 第 5 步檢查全部符合
- [ ] 第 8 步全部打勾
- [ ] 第 9 步還原演練成功
- [ ] 隔天早上看得到 03:30 的備份檔

進入第 3 階段（你自己的班級）前還要決定：異地備份放哪裡；Ubuntu 22.04 一般支援到 2027 年 4 月，何時處理；提醒老師原因與備註不要寫學生姓名、健康或家庭狀況。
