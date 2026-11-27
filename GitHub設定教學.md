# GitHub 雲端更新：第一次設定（約 30–40 分鐘，只做一次）

設定好之後，Claude 改完程式推上 GitHub，雲端會自動打包；盒子上的 App 會跳「☁ 有新版」，按一下就更新。
不用再插 TF 卡，也不需要 Android Studio（BUILD_AND_INSTALL.bat 會自己下載需要的工具）。

> ⚠ 這個 repo 會是 **Public（公開）**，盒子才能不用密碼下載更新。
> 所以**簽章鑰匙（keystore 資料夾）絕對不能上傳**。下面的順序就是為了避開這件事。

---

## 1. 註冊或登入 GitHub
到 https://github.com → **Sign up**，用 email 註冊（免費）。已經有帳號就直接登入。

## 2. 建一個 repo（放程式的地方）
1. 右上角「＋」→ **New repository**
2. Repository name 打：`TboxCheck`
3. 選 **Public**
4. **不要**勾「Add a README file」
5. 按 **Create repository**

## 3. 打開雲端打包的寫入權限
repo 頁 → **Settings** → 左邊 **Actions** → **General** → 拉到最下面 **Workflow permissions**
→ 選 **Read and write permissions** → 按 **Save**。

## 4. 在電腦上做簽章鑰匙（同時會做出第一個 APK）
1. 把 `TboxCheck.zip` 解壓到 `D:\CarUI\`，會得到 `D:\CarUI\TboxCheck\`。
2. 點兩下 `BUILD_AND_INSTALL.bat`。
   - 它會自動下載 Java、Android SDK，做出簽章鑰匙，再打包 APK。第一次大約 15–30 分鐘，電腦要能上網。
   - 做好後，桌面會多一個 `TboxCheck` 資料夾，裡面有 APK 和 `keystore_backup`（鑰匙備份，**要留著**）。
   - 出現紅字就整段複製給 Claude。
3. 點兩下 `MAKE_GITHUB_KEY.bat`，它會打開一個記事本，裡面有兩段文字。

## 5. 把鑰匙放到 GitHub Secrets（不會公開）
repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**
- Name：`KEYSTORE_B64`，Secret：貼記事本的**第一段**（很長一行，全部複製）→ **Add secret**
- 再按一次 New repository secret。Name：`KEYSTORE_PASS`，Secret：貼**第二段** → **Add secret**

兩個都加好後，把桌面那個 `KEYSTORE_FOR_GITHUB.txt` 刪掉。

## 6. 把程式放上去（擇一）

**A．請 Claude 推（推薦）**
跟 Claude 說「幫我推到 你的帳號/TboxCheck」。Claude 會連到你的 GitHub 用 git 推上去，`keystore` 會自動被排除。連不上的話，Claude 會告訴你要在 claude.ai 的哪裡開權限。

**B．自己上傳**
1. 把 `TboxCheck.zip` **再解壓一份到別的地方**，例如桌面的 `TboxCheck_upload`。
   這份是乾淨的，裡面沒有鑰匙。**不要**用 D:\CarUI\TboxCheck 那份上傳。
2. repo 頁 → **Add file** → **Upload files**。
3. 打開 `TboxCheck_upload\TboxCheck`，把**裡面的東西**全選、拖進網頁。
4. 按 **Commit changes**。
5. 檢查 repo 裡有沒有 `.github` 資料夾。沒有的話：
   Add file → **Create new file** → 檔名打 `.github/workflows/build.yml` → 貼上 `app/src/main/assets/www/gh_workflow.txt` 的全部內容 → Commit changes。

## 7. 等雲端打包
repo → **Actions**：
- 黃色：打包中（5–10 分鐘）
- 綠色：好了
- 紅色：點進去，把紅字截圖給 Claude

## 8. 裝到盒子上
綠了之後，repo 右邊會出現 **Releases**，裡面有 `TboxCheck_V版本_S外殼.apk`（例如 `TboxCheck_V0.1.60_S12.apk`）。兩種裝法：
- 在盒子上用瀏覽器打開 `github.com/你的帳號/TboxCheck/releases` → 下載 APK → 安裝。
- 或者把桌面 `TboxCheck` 資料夾裡的 APK 放進 TF 卡，在盒子上安裝。兩個用的是同一把鑰匙，之後都能直接更新。

裝好後打開 App → ☰ → ⚙ 設定 → ☁ 雲端更新：repo 會自動填好。按 **🔍 測試**，出現 ✅ 就完成了。

---

## 之後每一版
Claude 改好推上去 → 等 5–10 分鐘 → 盒子上的 App 上方跳「☁ 有新版」→ 按「⬇ 更新」。
- 只改畫面：馬上換好，不用重裝。
- 改到外殼：會跳系統安裝畫面，按「更新」。
- 新版打不開時，15 秒內會自動換回舊版。
