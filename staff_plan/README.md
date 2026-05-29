# Staff Plan

Aplikasi internal untuk perencanaan staf, manajemen proyek, dan pemantauan izin — dibangun dengan Next.js App Router dan Prisma.

## Fitur Utama

- **Gantt Planning** — jadwal penugasan staf per proyek dengan dukungan zoom hari/minggu/bulan, drag-to-resize, shift+drag untuk izin multi-hari.
- **Manajemen Auftrag** — intake order dari PDF (ekstraksi otomatis), linking ke Project, tracking deadline "To Bali" / "From Bali".
- **Izin & Kuota** — pencatatan cuti / sakit / izin pribadi / dinas luar dengan kuota tahunan, konflik detektor, heatmap per karyawan, upload surat dokter.
- **Approval workflow** — pending → approved/rejected untuk izin.
- **Autentikasi berbasis role** — STAFF, ADMIN via NextAuth + bcrypt.

## Tech Stack

### Framework & Runtime
| Kategori | Teknologi | Versi |
|----------|-----------|-------|
| Framework web | [Next.js](https://nextjs.org/) (App Router) | 16.2.3 |
| UI library | [React](https://react.dev/) + React DOM | 19.2.4 |
| Bahasa | [TypeScript](https://www.typescriptlang.org/) | ^5 |
| Runtime | Node.js | 20+ |

### Database & ORM
| Kategori | Teknologi | Versi |
|----------|-----------|-------|
| Database | [SQLite](https://www.sqlite.org/) (file `dev.db`) | — |
| ORM | [Prisma](https://www.prisma.io/) + `@prisma/client` | ^5.22.0 |

### Autentikasi
| Kategori | Teknologi | Versi |
|----------|-----------|-------|
| Auth | [NextAuth.js](https://next-auth.js.org/) | ^4.24.13 |
| Password hashing | [bcryptjs](https://github.com/dcodeIO/bcrypt.js) | ^3.0.3 |

### UI & Styling
| Kategori | Teknologi | Versi |
|----------|-----------|-------|
| CSS framework | [Tailwind CSS](https://tailwindcss.com/) (via `@tailwindcss/postcss`) | ^4 |
| Post-processor | PostCSS | (bundled) |
| Date utilities | [date-fns](https://date-fns.org/) | ^4.1.0 |

### Tooling
| Kategori | Teknologi | Versi |
|----------|-----------|-------|
| Linter | [ESLint](https://eslint.org/) + `eslint-config-next` | ^9 |
| Script runner | [tsx](https://github.com/privatenumber/tsx) (TypeScript CLI runner) | ^4.21.0 |
| Env loader | [dotenv](https://github.com/motdotla/dotenv) | ^17.4.1 |
| Type defs | `@types/node`, `@types/react`, `@types/react-dom`, `@types/bcryptjs` | — |

### Arsitektur
- **App Router** (`src/app/**`) — routing berbasis folder dengan server components.
- **Route group** `(app)` — halaman terautentikasi (Planning, Auftrage, Projects, Employees, Specs, Recommend).
- **Route handler API** `src/app/api/**` — endpoint REST untuk auftrag, proyek, karyawan, izin, upload PDF.
- **Shared utilities** `src/lib/**` — helper Gantt, auth, util tanggal, validasi.
- **Client components** `src/components/**` — komponen interaktif (GanttChart, LeaveModal, ConfirmDialog, dll).

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Generate Prisma Client & migrasi database
npx prisma migrate dev

# 3. (Opsional) Seed data awal
npx tsx scripts/seed.ts

# 4. Jalankan dev server
npm run dev
```

Aplikasi tersedia di [http://localhost:3000](http://localhost:3000).

## Scripts

| Command | Deskripsi |
|---------|-----------|
| `npm run dev` | Jalankan dev server dengan hot-reload |
| `npm run build` | Build produksi |
| `npm run start` | Jalankan build produksi |
| `npm run lint` | Lint seluruh kode dengan ESLint |

## Catatan

Versi Next.js ini (16.2.3) memiliki API yang bisa berbeda dari dokumentasi umum. Lihat `AGENTS.md` dan `node_modules/next/dist/docs/` untuk detail konvensi yang berlaku.
