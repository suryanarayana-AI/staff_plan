export type Employee = {
  id: string;
  name: string;
  position: string;
  status: string;
  order: number;
  startDate?: string | null;
};

export type Project = {
  id: string;
  code: string;
  name: string;
  location: string;
  status: string;
  color: string;
  coordinator?: string;
  planningLabel?: string;
  /** Auftrag terkait (untuk planning projects) — dipakai membuka panel Staffing. */
  auftragId?: string;
};

export type DeadlineMark = "" | "ON_TIME" | "LATE_SEND" | "OVER_CUSTOMER";

export type Assignment = {
  id: string;
  employeeId: string;
  projectId: string | null;
  type: string;
  startDate: string;
  endDate: string;
  notes: string;
  deadlineMark: DeadlineMark;
  /** Grup weekend-split: segmen-segmen dari satu assignment logis berbagi id ini.
   *  null = assignment tunggal (tidak dipecah). */
  splitGroupId: string | null;
};

export type AssignmentWithRelations = Assignment & {
  project: Project | null;
  employee: Employee;
};

// ─── Leave / Izin ────────────────────────────
export type LeaveType = "SAKIT" | "CUTI" | "IZIN_PRIBADI" | "DINAS_LUAR";
export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED";

export type LeaveRecord = {
  id: string;
  employeeId: string;
  date: string;
  startMinute: number;
  endMinute: number;
  leaveType: LeaveType;
  status: LeaveStatus;
  reason: string;
  attachmentPath?: string | null;
  attachmentName?: string | null;
  decidedById?: string | null;
  decidedAt?: string | null;
};

export type LeaveWithEmployee = LeaveRecord & { employee: Employee };

export type ViewMode = "hour" | "day" | "week";

export type GanttConfig = {
  viewMode: ViewMode;
  startDate: Date;
  endDate: Date;
  dayWidth: number;
  rowHeight: number;
  barHeight: number;
  markWeekends: boolean;
  excludeWeekends: boolean;
};

export type DragState = {
  type: "move" | "resize-left" | "resize-right";
  assignmentId: string;
  startX: number;
  originalStartDate: Date;
  originalEndDate: Date;
} | null;

// ─── Aufträge ────────────────────────────────

export type Auftrag = {
  id: string;
  auftragNr: string;
  projektNo: string;
  projektort: string;
  projektname: string;
  adresse: string;
  bereichsleitung: string;
  prioritaet: string;
  projekttyp: string;
  schwierigkeitsgrad: string;
  messverfahren: string;
  cadSystem: string;
  aufnahmeVon: string | null;
  aufnahmeBis: string | null;
  datenToAsia: string | null;
  datenFromAsia: string | null;
  datenabgabe: string | null;
  budgetBL: number;
  budgetPL: number;
  budgetDS: number;
  budgetMMU: number;
  budget3D: number;
  budget2D: number;
  coordinator: string;
  format: string;
  lod: string;
  hoursTotal: number;
  collum: number;
  timeNeeded: number;
  kelebihan: number;
  spareRegister: number | null;
  bemerkungen: string;
  titelblat: string;
  hotlink: string;
  video: boolean;
  tanggalMulai: string | null;
  specialistAtap: string;
  specialistFenster: string;
  specialistUmgebung: string;
  specialistTangga: string;
  specialistStahl: string;
  specialistPipa: string;
  specialistLantai: string;
  highlightInfo: string;
  postScript: string;
  overtimeNote: string;
  overdateNote: string;
  // Webapp-port fields
  docType: string;              // "auftrag" | "project_info"
  sourceFilename: string | null;
  rowColor: string | null;      // hex color untuk highlight visual
  coordinatorManual: string;
  ket: string;
  confidenceJson: string;
  completedAt: string | null;
  status: string;
  linkedProjectId: string | null;
  linkedProject?: Project | null;
  auftragPdfPath: string | null;
  projectInfoPdfPath: string | null;
  piUploadedAt: string | null;
};

// Confidence level dari hasil parse PDF
export type ConfidenceLevel = "high" | "medium" | "low";
export type AuftragConfidence = Record<string, ConfidenceLevel>;

// ─── Team Staffing & Column Distribution ─────

export type StaffingRole = "KOOR_UTAMA" | "KOOR_PEMBANTU" | "SPECIALIST";
export type SpecialistType =
  | "ATAP" | "FENSTER" | "UMGEBUNG" | "TANGGA" | "STAHL" | "PIPA" | "LANTAI" | "GENERAL";

export type StaffingMember = {
  id: string;
  staffingId: string;
  employeeId: string;
  roleName: StaffingRole | string;
  specialistType: SpecialistType | "";
  allocatedColumns: number;
  isCoordinator: boolean;
  order: number;
  employee?: Employee;
};

export type ProjectStaffing = {
  id: string;
  auftragId: string;
  anchorDate: string | null;
  collumBudget: number;
  status: string; // DRAFT | APPLIED
  members: StaffingMember[];
};

/** Hasil engine (resolveCollisions) yang dikirim ke UI sebagai proposal. */
export type StaffingProposal = {
  delta: number;
  unresolvedColumns: number;
  spills: { fromMemberId: string; toMemberId: string; columns: number }[];
  addedMembers: { employeeId: string; specialistType: SpecialistType; columns: number }[];
  candidates: { employeeId: string; specialistType: SpecialistType }[];
  /** Sumbu waktu bersama untuk mini-timeline per baris. */
  window: { start: string; end: string } | null;
  /** Usulan "Bagi cerdas" — rata, sadar kapasitas (free runway). */
  suggestedEven: { memberId: string; columns: number }[];
  /** Usulan "Bagi sesuai spesifikasi" — bobot jam ProjectSpec; null bila tak ada spec. */
  suggestedSpec: { memberId: string; columns: number }[] | null;
  placements: {
    memberId: string;
    employeeId: string;
    allocatedColumns: number;
    placedColumns: number;
    start: string | null;
    end: string | null;
    isCoordinator: boolean;
    coordinatorMarkDate: string | null;
    /** Ruang kosong (hari kerja bebas dari anchor sampai project lama). */
    freeColumns: number;
    /** Occupancy (project lama) dipotong ke window, untuk strip abu-abu. */
    busy: { start: string; end: string }[];
  }[];
  warnings: string[];
};

// ─── Specifications ──────────────────────────

export type Skill = {
  id: string;
  name: string;
  category: string;
  description: string;
  order: number;
};

export type EmployeeSkillRating = {
  id: string;
  employeeId: string;
  skillId: string;
  year: number;
  rating: number;
  ratingLabel: string;
};

export type EmployeeWithSkills = Employee & {
  skills: (EmployeeSkillRating & { skill: Skill })[];
};

export type BudgetTier = {
  id: string;
  name: string;
  minHours: number;
  maxHours: number;
  headcount: number;
  order: number;
};

export type TemplateRole = {
  id: string;
  templateId: string;
  roleName: string;
  requiredSkillId: string | null;
  minRating: number;
  order: number;
  requiredSkill?: Skill | null;
};

export type BudgetTemplate = {
  id: string;
  budgetTierId: string;
  name: string;
  description: string;
  order: number;
  roles?: TemplateRole[];
};

export type BudgetTierWithTemplates = BudgetTier & {
  templates: (BudgetTemplate & { roles: TemplateRole[] })[];
};

export type ProjectSpec = {
  id: string;
  projectId: string;
  templateId: string;
  totalHours: number;
  startDate: string | null;
  endDate: string | null;
  status: string;
};

export type ProjectSpecRequirement = {
  id: string;
  projectSpecId: string;
  skillId: string;
  roleName: string;
  minRating: number;
  assignedEmployeeId: string | null;
  hours: number;
  skill?: Skill;
  assignedEmployee?: Employee | null;
};

export type ProjectSpecWithRelations = ProjectSpec & {
  project: Project;
  template: BudgetTemplate & { roles: TemplateRole[]; budgetTier: BudgetTier };
  requirements: ProjectSpecRequirement[];
};

export type EmployeeSuggestion = {
  employeeId: string;
  employeeName: string;
  rating: number;
  ratingLabel: string;
  currentLoad: number;
};

export type RequirementSuggestion = {
  requirementId: string;
  roleName: string;
  skillName: string;
  candidates: EmployeeSuggestion[];
};
