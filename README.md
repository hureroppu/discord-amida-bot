# 🎁 Discord専用プレゼント交換あみだくじBot

Discordサーバー内だけで完結する、プレゼント交換専用のあみだくじBotです。  
参加者はボタンだけで参加でき、主催者が抽選を開始すると**実際のあみだくじの横線を生成・経路計算**し、**全員が1人に贈り、全員が1人から受け取る「1つの循環の輪」**で交換相手を決定します。

抽選結果とともに、スマートフォンでも見やすい**高解像度あみだくじ画像（PNG）**と**経路アニメーション（GIF）**を自動でDiscordに投稿します。

---

## 主な特徴

- **Discord内完結**: Webサイト不要。`/amida` コマンドとボタン操作のみで募集〜抽選〜結果発表まで完結します。
- **1つの循環輪を数学的に保証**:
  - 自分自身への割り当てなし
  - 重複・未割り当てなし
  - `A ↔ B` と `C ↔ D` のように小さな輪に分かれる結果を禁止し、`A → B → C → D → A` のように全員が1つの輪でつながる結果のみを確定
  - 実際のあみだくじ横線から厳密に経路をたどって算出（結果を別のランダム処理で上書きしません）
  - ランダム再試行が上限に達した場合は、非交差横線そのものを構築する安全な代替あみだくじ生成へ自動フォールバック
- **高解像度PNG + 経路アニメーションGIF**:
  - Windows日本語フォントを自動検出して美しく描画
  - 参加人数・長い名前に応じて画像サイズ・文字サイズを自動調整
  - 各参加者の色分け経路（横線は左→右 / 右→左の二重カラーライン）で視認性を確保
- **SQLite永続化 & 再起動復元**:
  - Node.js標準SQLite（`node:sqlite`）を使用し、Visual Studio等のC++ビルドツール不要でWindowsですぐ動作
  - Bot再起動後も開催中イベント・参加者一覧・抽選結果を復元（抽選途中で異常終了した場合も安全に復旧）
- **セキュリティ & エラー対策**:
  - 主催者以外の管理操作（締め切り・抽選・リセット・キャンセル）を拒否
  - ボタン連打や同時クリックによる二重抽選・重複参加をロック＋DBトランザクションで防止
  - 抽選開始後・完了後の変更を一切禁止
- **プライバシー設定の拡張設計**:
  - 初期実装は「全体公開モード」で動作し、将来「個別DM通知モード」へ拡張できる構造（`privacy_mode` カラム・`notifier.js`）を備えています。

---

## 動作環境（Windows向け）

- **OS**: Windows 10 / 11
- **Node.js**: `v22.5.0` 以上（推奨: `v24.x` LTS）
  - 確認方法: PowerShellで `node -v` を実行

---

## 導入・起動手順（Windows）

### 1. Discord Bot の作成（Discord Developer Portal）

1. [Discord Developer Portal](https://discord.com/developers/applications) にアクセスし、「**New Application**」から新しいアプリを作成します。
2. 左メニュー「**General Information**」から **Application ID**（Client ID）を控えます。
3. 左メニュー「**Bot**」を開き、「**Reset Token**」から **Bot Token** を発行して控えます（他人に共有しないでください）。
4. 左メニュー「**OAuth2**」→「**URL Generator**」を開きます。
   - **SCOPES**: `bot`, `applications.commands` にチェック
   - **BOT PERMISSIONS**: 以下にチェック
     - `View Channels`（チャンネルを見る）
     - `Send Messages`（メッセージを送信）
     - `Embed Links`（埋め込みリンク）
     - `Attach Files`（ファイルを添付）
     - `Read Message History`（メッセージ履歴を読む）
5. 生成された招待URLをブラウザで開き、Botを導入したい自分のDiscordサーバーに招待します。

### 2. 依存パッケージのインストール

PowerShellを開き、`discord-amida-bot` フォルダへ移動してインストールします。

```powershell
cd discord-amida-bot
npm install
```

### 3. 環境変数（`.env`）の設定

`.env.example` をコピーして `.env` を作成します。

```powershell
Copy-Item .env.example .env
```

作成した `.env` をエディタで開き、先ほど控えた値を記入します。

```env
DISCORD_TOKEN=ここにBotのトークンを貼り付け
DISCORD_CLIENT_ID=ここにApplication IDを貼り付け

# （任意）特定のテストサーバーへ即座にコマンド反映したい場合のみサーバーIDを設定
# 空欄の場合はグローバル登録になります（反映に最大1時間かかる場合があります）
DISCORD_GUILD_ID=

# （任意）SQLite保存先
DATABASE_PATH=./data/amida.db

# （任意）ランダム再生成の最大試行回数
AMIDA_MAX_ATTEMPTS=500

# （任意）アニメーションGIFを生成するか（true / false）
ENABLE_ANIMATION_GIF=true
```

> **重要**: `.env` は `.gitignore` によりGit管理対象外になっています。トークンをGitHub等へ公開しないでください。

### 4. スラッシュコマンド（`/amida`）の登録

初回起動前（またはコマンド仕様を変更したとき）に1回実行します。

```powershell
npm run register
```

### 5. Bot の起動

```powershell
npm start
```

以下のように表示されれば起動成功です。

```text
[SQLite] データベースを初期化しました: ...\discord-amida-bot\data\amida.db
[Bot起動] ログイン成功: YourBotName#1234
[再起動復元] 進行中イベント 0件を復元しました（メッセージ同期: 0件）。
[Bot起動] プレゼント交換あみだくじBotの待機を開始しました。
```

停止するときは PowerShell 上で `Ctrl + C` を押してください。

---

## Discord上での使い方

### 1. イベント作成（主催者）
テキストチャンネルでスラッシュコマンドを実行します。

```text
/amida event_name:クリスマスプレゼント交換
```
※ 任意オプション `max_participants` で参加人数上限（2〜50人）を設定できます。

### 2. 参加・メモ追加・参加取り消し（参加者）
投稿された募集メッセージの下にあるボタンを押すだけで参加できます。
- **🎁 参加する**: モーダルが開き、アレルギー・NG・要望などのメモ（任意・空欄OK）を入力して参加登録できます（同じユーザーの重複参加は自動防止）。
- **➕ メモ追加**: 参加済みユーザーが、締め切り前であれば既存メモを残したまま追記できます（※既存メモの編集・削除は不可、追加のみ）。
- **↩️ 参加取り消し**: 締め切り前であれば取り消し可能。

※ 登録されたアレルギー・メモは、募集中の参加者一覧および**抽選結果発表の「贈る相手」の下**に表示されるため、プレゼント選びの際に見落としを防げます。

### 3. 参加締め切り（主催者のみ）
- **🔒 参加締め切り**: 新規参加を停止し、参加者一覧を確定します（2人未満の場合は締め切り不可）。

### 4. 抽選開始（主催者のみ）
- **🎲 抽選開始**: あみだくじ横線生成 → 経路計算 → 単一循環検証 → PNG/GIF生成 → SQLite保存 → 結果発表を自動実行します。
- 抽選完了後は参加者や結果の変更はできません。

### 5. その他の管理者操作（主催者のみ）
- **🔄 イベントリセット**: 抽選開始前のみ有効。参加者一覧を初期化して募集中に戻します。
- **🚫 抽選キャンセル**: 抽選開始前のみ有効。イベントをキャンセル状態にします。
- **✨ 新しいイベント作成**: 抽選完了・キャンセル後に表示。モーダル画面から続けて新しいイベントを作成できます（`/amida` でも作成可能）。

---

## テスト・ローカル画像プレビュー

Discordに接続せずに、あみだくじアルゴリズム・単一循環検証・SQLite永続化・画像生成・Bot操作フローをローカルで検証できます。

```powershell
# 全自動テスト実行
npm test

# サンプルあみだくじ画像（PNG / GIF）を preview/ フォルダに出力
npm run preview:image
```

---

## ディレクトリ構成

```text
discord-amida-bot/
├── package.json
├── .env.example
├── .gitignore
├── README.md
├── scripts/
│   └── generate-preview.js       # ローカル画像プレビュー生成スクリプト
├── src/
│   ├── index.js                  # Bot本体エントリーポイント
│   ├── config.js                 # 環境変数読み込み・検証
│   ├── constants.js              # 状態定数・ボタンID定義・上限値
│   ├── commands/
│   │   ├── amida.js              # /amida スラッシュコマンド定義
│   │   └── register.js           # Discordコマンド登録スクリプト
│   ├── db/
│   │   ├── database.js           # SQLite初期化・スキーマ・トランザクション
│   │   └── eventRepository.js    # イベント/参加者/抽選結果の永続化と再起動復旧
│   ├── amida/
│   │   ├── generator.js          # ランダム非交差横線生成＋安全な構成的代替生成
│   │   ├── tracer.js             # 厳密な経路トレース計算
│   │   ├── validator.js          # 単一循環輪・重複・自己割当・横線一致の独立検証
│   │   └── engine.js             # 抽選統括エンジン
│   ├── renderer/
│   │   ├── fonts.js              # Windows/macOS/Linux 日本語フォント自動登録
│   │   ├── layout.js             # 参加人数対応レスポンシブレイアウト・カラーパレット
│   │   ├── pngRenderer.js        # 高解像度PNG画像生成
│   │   └── gifRenderer.js        # 経路アニメーションGIF生成
│   ├── discord/
│   │   ├── embeds.js             # 募集・結果発表Embedビルダー
│   │   ├── components.js         # 状態連動ボタン・新規イベント作成モーダル
│   │   ├── interactionHandler.js # コマンド/ボタン/モーダル処理・排他制御
│   │   ├── notifier.js           # 結果通知（全体公開＋将来DM拡張フック）
│   │   └── recovery.js           # Bot再起動時のイベント復元・メッセージ同期
│   └── utils/
│       └── lock.js               # イベント単位の非同期ロック（連打・競合対策）
└── tests/
    ├── amida.test.js             # あみだくじ生成・単一循環検証ストレステスト
    ├── database.test.js          # SQLite永続化・再起動・クラッシュ復旧テスト
    ├── renderer.test.js          # PNG・GIF生成テスト
    └── interaction.test.js       # Discord全操作E2Eテスト
```

---

## 24時間365日クラウド稼働（PCを閉じても動かす）

PCの電源を切ってもBotを常時稼働させたい場合は、同梱の `Dockerfile` を使ってクラウドへデプロイできます（Debian上に日本語フォント `fonts-noto-cjk` が自動導入され、`AUTO_REGISTER_COMMANDS=true` により起動時に `/amida` も自動登録されます）。

### Railway へのデプロイ例（いちばん簡単）

1. `discord-amida-bot` フォルダの中身を自分の GitHub リポジトリ（**Private 推奨**）にプッシュします（`.env` は `.gitignore` により除外されます）。
2. [Railway](https://railway.com/) にログインし、「**New Project**」→「**Deploy from GitHub repo**」でリポジトリを選択します（`Dockerfile` を自動検出します）。
   - ※ 親リポジトリごとプッシュした場合は、Settings の **Root Directory** に `discord-amida-bot` を指定してください。
3. **Variables**（環境変数）に以下を追加します：
   - `DISCORD_TOKEN`: Botトークン
   - `DISCORD_CLIENT_ID`: Application ID
   - `DISCORD_GUILD_ID`: （任意）即時反映したいサーバーID
   - `AUTO_REGISTER_COMMANDS`: `true`
   - `DATABASE_PATH`: `/app/data/amida.db`
4. **Volumes**（永続ディスク）を追加し、Mount Path を `/app/data` に設定します（再デプロイしてもSQLiteデータが消えなくなります）。
5. デプロイ完了後、PCを閉じても24時間稼働します。

---

## トラブルシューティング

- **`/amida` がDiscordに表示されない**
  - `npm run register` を実行したか確認してください。
  - `.env` に `DISCORD_GUILD_ID` を未設定にした場合、グローバル反映まで最大1時間かかることがあります。すぐ試したい場合はサーバーIDを設定して再度 `npm run register` を実行してください。
- **抽選時に画像が送信されない / 権限エラーになる**
  - Botロールにチャンネルの「メッセージを送信」「ファイルを添付」「埋め込みリンク」権限が付与されているか確認してください。
- **アニメーションGIFを無効にしたい（送信をさらに高速化したい）**
  - `.env` で `ENABLE_ANIMATION_GIF=false` に設定してBotを再起動してください（高解像度PNGのみ送信されます）。
