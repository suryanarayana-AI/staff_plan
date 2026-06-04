# Panduan Kolaborasi — staff_plan

Panduan kerja tim memakai Git & GitHub (alur **GitHub Flow**). Tujuannya: kerja
paralel tanpa saling menimpa, dan `master` selalu bersih & stabil.

> **Aturan inti:** Semua perubahan masuk ke `master` **HANYA lewat Pull Request (PR)**.
> Tidak ada `git push` langsung ke `master`. Tidak ada saling-tarik branch antar orang.

---

## 1. Konsep dasar (3 istilah)

| Istilah | Artinya |
|---|---|
| **Branch** | Salinan kerja terpisah. Tiap tugas punya branch sendiri agar tidak ganggu yang lain. |
| **master** | Branch resmi & stabil. Sumber kebenaran. Hanya diisi lewat PR. |
| **PR (Pull Request)** | Pengajuan di **website GitHub** untuk menggabungkan branch Anda ke `master`, agar bisa ditinjau dulu. |

**Pembagian alat:**

| Aktivitas | Di mana |
|---|---|
| Branch, commit, **push** | Terminal (`git`) |
| Buat **PR**, review, **Merge** | Website **github.com** (browser) |
| Ambil hasil dari `master` | Terminal (`git pull --rebase`) |

---

## 2. Aturan emas

| ✅ Lakukan | ❌ Hindari |
|---|---|
| 1 tugas = 1 branch, dibuat dari `master` | Push langsung ke `master` |
| `git pull --rebase` (sebelum kerja & sebelum push) | `git pull` biasa pada branch yang sudah menyimpang |
| Integrasi **lewat PR ke `master`** | `git pull origin branch-lain` / merge branch lain ke branch kerja |
| Commit kecil & sering, pesan jelas | PR raksasa berisi banyak fitur campur |
| `git switch` ke branch teman **hanya** untuk lihat/uji | `git push --force` ke branch bersama |
| Cek app jalan setelah merge/pull | Edit branch yang sama dari 2 tempat (laptop lain / GitHub web) |

---

## 3. Alur lengkap per tugas

```bash
# 1) Mulai dari master terbaru
git switch master
git pull --rebase

# 2) Buat branch khusus untuk tugas ini (nama jelas)
git switch -c feature/nama-fitur        # atau fix/nama-bug

# 3) Kerja → commit kecil & sering
git add -A
git commit -m "pesan jelas: apa yang diubah & kenapa"

# 4) Push BRANCH SENDIRI (bukan master)
git push -u origin feature/nama-fitur
```

Lanjut ke **website GitHub** untuk membuat PR (lihat bagian 4).

> Konvensi nama branch: `feature/...` (fitur baru), `fix/...` (perbaikan bug),
> `chore/...` (perapian/konfigurasi).

---

## 4. Membuat Pull Request (di github.com)

1. Buka repo di **github.com** → biasanya muncul tombol **"Compare & pull request"**.
   (Atau tab **"Pull requests"** → **"New pull request"**.)
2. Pastikan **base = `master`**, **compare = branch Anda**.
3. Isi **judul** + **deskripsi** (apa yang berubah, kenapa, cara mengetesnya).
4. Klik **"Create pull request"**.

> Setelah PR dibuat, jika perlu revisi: cukup `commit` & `push` lagi ke branch yang
> sama — **PR ter-update otomatis**, tidak perlu bikin PR baru.

---

## 5. Review & Merge PR (peran reviewer/editor)

**a. Uji kodenya (opsional, di lokal):**
```bash
git fetch
git switch branch-yang-di-PR
git pull --rebase
npm install
npx prisma generate
npm run dev                 # jalankan & uji
git switch master           # kembali setelah selesai menguji
```

**b. Beri penilaian (di GitHub):** tab **"Files changed"** → **"Review changes"** →
**Approve** (atau **Request changes** bila perlu revisi).

**c. Merge ke master (di GitHub):** klik **"Merge pull request"** →
pilih **Squash and merge** (disarankan, riwayat rapi) → **"Confirm merge"**.
**← Di sinilah kerjaan resmi masuk `master`.**

**d. Bersih-bersih:** klik **"Delete branch"**.

> Langkah merge ini **murni di website GitHub** — tidak ada perintah terminal.

---

## 6. Mengambil kerjaan orang lain

| Tujuan | Ambil dari | Perintah |
|---|---|---|
| Kerjaan yang **sudah selesai** (PR sudah di-merge) | **`master`** ✅ utama | `git switch master && git pull --rebase` |
| **Lihat/uji** kerjaan yang belum selesai | branch orang itu | `git fetch && git switch branch-mereka` |
| **Lanjutkan** kerjaan belum selesai (jarang) | branch baru dari branch mereka | `git switch -c x origin/branch-mereka` |

Setelah ada update di `master`, sinkronkan branch Anda yang sedang jalan:
```bash
git switch branch-saya
git rebase master           # taruh kerjaan Anda di atas master terbaru
```

---

## 7. Kerja berdua di SATU branch (mis. pair programming)

Hindari sebagai default, tapi kalau perlu — rutinnya:
```bash
git pull --rebase                       # sebelum mulai
# ...kerja...
git add -A && git commit -m "..."
git pull --rebase                       # sebelum push (jaga-jaga teman sudah push)
git push
```
Kalau `git push` ditolak ("rejected — behind"): **jangan `--force`** →
`git pull --rebase` lalu `git push` lagi.

---

## 8. Khusus repo ini (Prisma & data)

Setiap habis `pull`/merge yang mengubah skema database, jalankan:
```bash
npm install
npx prisma generate
npx prisma migrate dev
```
- File `.env` dan database (`dev.db`) **tidak masuk Git** (lihat `.gitignore`) —
  tiap orang punya DB lokal sendiri.
- Jangan commit kredensial / file rahasia.

---

## 9. Troubleshooting

**"`git push` ditolak (rejected, behind)"**
→ Remote punya commit baru. `git pull --rebase` lalu `git push`. Jangan `--force`.

**"Ada konflik saat rebase"**
→ Git berhenti & menandai file bentrok. Buka file, pilih versi yang benar, lalu:
```bash
git add <file-yang-sudah-dibetulkan>
git rebase --continue
```
Mau batal? `git rebase --abort`.

**"Perubahan saya kok hilang/balik setelah pull?"**
→ Hampir selalu karena **menggabung branch lain** ke branch kerja, atau branch sama
diedit dari 2 tempat lalu di-`git pull` biasa. Cegah dengan: **selalu `git pull --rebase`**,
**jangan merge branch lain ke branch kerja**, dan **cek cepat app jalan setelah pull/merge**.

**"Mau pindah branch tapi ada perubahan belum disimpan"**
→ Commit dulu, atau simpan sementara: `git stash` → pindah → `git stash pop`.

---

## 10. Checklist ringkas (tempel di dekat meja)

**Mulai tugas:**
- [ ] `git switch master && git pull --rebase`
- [ ] `git switch -c feature/...`

**Selesai tugas:**
- [ ] `git add -A && git commit -m "..."`
- [ ] `git pull --rebase` (kalau branch bersama)
- [ ] `git push -u origin feature/...`
- [ ] Buka PR di GitHub → base `master`
- [ ] Minta review

**Sebagai reviewer:**
- [ ] (opsional) uji lokal: `fetch` + `switch` + `npm run dev`
- [ ] Approve di GitHub
- [ ] **Merge pull request** (Squash) → Confirm
- [ ] Delete branch

**Sehari-hari:**
- [ ] Selalu `git pull --rebase` (bukan `git pull` biasa)
- [ ] Jangan push ke `master`, jangan `--force`, jangan merge branch lain ke branch kerja
- [ ] Setelah pull/merge → cek app jalan
