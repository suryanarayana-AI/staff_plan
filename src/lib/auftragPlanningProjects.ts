import type { Auftrag, Prisma, PrismaClient, Project } from "@prisma/client";

export const PLANNING_AUFTRAG_STATUSES = ["READY", "ON_PROCESS"] as const;

type PrismaLike = PrismaClient | Prisma.TransactionClient;
type PlanningProject = Project & {
  coordinator: string;
  planningLabel: string;
  auftragId: string;
};
type AuftragForProject = Pick<
  Auftrag,
  | "id"
  | "auftragNr"
  | "projektNo"
  | "projektname"
  | "projektort"
  | "rowColor"
  | "status"
  | "linkedProjectId"
  | "coordinator"
  | "coordinatorManual"
>;

const DEFAULT_PROJECT_COLOR = "#3B82F6";

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function isPlaceholderName(value: string | null | undefined): boolean {
  const text = clean(value).toUpperCase();
  return text === "" || text === "-" || text === "?" || text === "N.N." || text === "NN" || text === "TBD" || /^X+$/.test(text);
}

export function coordinatorOf(auftrag: AuftragForProject): string {
  if (!isPlaceholderName(auftrag.coordinatorManual)) return clean(auftrag.coordinatorManual);
  if (!isPlaceholderName(auftrag.coordinator)) return clean(auftrag.coordinator);
  return "";
}

/** Normalisasi nama untuk pencocokan ke Employee (trim + lowercase). */
export function normalizeName(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** Ambil Coordinator PERTAMA — field bisa berisi banyak nama
 *  ("Ajas, Alink, Angga" / "Ajas / Alink"). Pakai yang paling awal. */
export function firstCoordinator(raw: string): string {
  return raw.split(/[,/;&]/)[0].trim();
}

function projectPayloadFromAuftrag(auftrag: AuftragForProject) {
  const code = clean(auftrag.projektNo) || clean(auftrag.auftragNr);
  const name = clean(auftrag.projektname) || clean(auftrag.projektort) || code;

  return {
    code,
    name,
    location: clean(auftrag.projektort),
    status: "ACTIVE",
    color: clean(auftrag.rowColor) || DEFAULT_PROJECT_COLOR,
  };
}

function withPlanningLabel(project: Project, auftrag: AuftragForProject): PlanningProject {
  const coordinator = coordinatorOf(auftrag);
  return {
    ...project,
    coordinator,
    planningLabel: [coordinator, clean(project.code), clean(project.name)].filter(Boolean).join(" - "),
    auftragId: auftrag.id,
  };
}

export function isPlanningAuftragStatus(status: string): boolean {
  return PLANNING_AUFTRAG_STATUSES.includes(status as (typeof PLANNING_AUFTRAG_STATUSES)[number]);
}

async function linkAuftragToProject(db: PrismaLike, auftragId: string, projectId: string): Promise<void> {
  try {
    await db.auftrag.update({
      where: { id: auftragId },
      data: { linkedProjectId: projectId },
    });
  } catch (error) {
    const code = error instanceof Error && "code" in error ? (error as { code?: string }).code : undefined;
    if (code !== "P2002") throw error;
  }
}

export async function ensurePlanningProjectForAuftrag(
  db: PrismaLike,
  auftrag: AuftragForProject,
): Promise<Project | null> {
  if (!isPlanningAuftragStatus(auftrag.status)) return null;

  const payload = projectPayloadFromAuftrag(auftrag);
  if (!payload.code) return null;

  if (auftrag.linkedProjectId) {
    try {
      return await db.project.update({
        where: { id: auftrag.linkedProjectId },
        data: payload,
      });
    } catch (error) {
      const code = error instanceof Error && "code" in error ? (error as { code?: string }).code : undefined;
      if (code !== "P2025") throw error;
    }
  }

  const existing = await db.project.findUnique({ where: { code: payload.code } });
  if (existing) {
    const project = await db.project.update({
      where: { id: existing.id },
      data: payload,
    });
    await linkAuftragToProject(db, auftrag.id, project.id);
    return project;
  }

  const project = await db.project.create({ data: payload });
  await linkAuftragToProject(db, auftrag.id, project.id);
  return project;
}

export async function syncPlanningProjectsFromAuftraege(db: PrismaLike): Promise<PlanningProject[]> {
  const auftraege = await db.auftrag.findMany({
    where: { status: { in: [...PLANNING_AUFTRAG_STATUSES] } },
    orderBy: [{ tanggalMulai: "asc" }, { createdAt: "desc" }],
  });

  const projects: PlanningProject[] = [];
  const seen = new Set<string>();

  for (const auftrag of auftraege) {
    const project = await ensurePlanningProjectForAuftrag(db, auftrag);
    if (!project || seen.has(project.id)) continue;
    seen.add(project.id);
    projects.push(withPlanningLabel(project, auftrag));
  }

  return projects;
}
