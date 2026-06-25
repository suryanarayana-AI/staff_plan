const STAFF_NAME_ORDER = [
  "Margi",
  "Eryan",
  "Marta",
  "Gunawan",
  "Harum",
  "Risma",
  "Satria",
  "Sinta",
  "Agus",
  "Sigit",
  "Eko",
  "Celia",
  "Ngurah",
  "Wisnu",
  "Asri",
  "Angga",
  "Reinard",
  "Rika",
  "Nana",
  "De Suka",
  "Rion",
  "Puja",
  "Fernando",
  "Viko",
  "Indah",
  "Pramesti",
  "Micho",
  "Danan",
  "Susila",
  "Esa",
  "Ayu",
  "Sudiarmana",
  "Made Adi",
  "Satya",
  "Juniarta",
  "Dwi",
  "Desak",
  "Alink",
  "Fajar",
  "Prasetya",
  "Lestari",
  "Budi",
  "Irawan",
  "Kevin",
  "Semara",
  "Wiguna",
  "Wirawan",
  "Dwita",
  "Mangde",
  "Beni",
  "Edy",
  "Wicaksana",
  "Subudi",
  "Ryan",
  "Wahyu",
  "Puji",
  "Febby",
  "Gusadhi",
  "Galih",
  "Putu Tri",
  "Sukmayadi",
  "Dayu",
  "Turah",
  "Ivan",
  "Oman",
  "Arya",
  "Haris",
  "Alit",
  "Shintya",
  "Bagas",
  "Lisa",
  "Febry",
  "Ema",
  "Wijaya",
  "Kurniawan",
  "Ruth",
  "Okta",
  "Pande",
] as const;

const STAFF_NAME_ALIASES: Record<string, string> = {
  martha: "marta",
  "tri eko": "eko",
  desuka: "de suka",
  "gus adhi": "gusadhi",
};

const UNKNOWN_STAFF_ORDER = Number.MAX_SAFE_INTEGER;
const IT_REGISTER_END_INDEX = 8;
const ADMIN_STAFF_NAMES = new Set(["deny", "diah", "eva"]);

export type StaffSectionId = "architect" | "it-register" | "admin";

export const STAFF_SECTION_TABS: { id: StaffSectionId; label: string }[] = [
  { id: "architect", label: "Arsitek" },
  { id: "it-register", label: "IT/Register" },
  { id: "admin", label: "Admin" },
];

function normalizeStaffName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

const staffOrderByName = new Map(
  STAFF_NAME_ORDER.map((name, index) => [normalizeStaffName(name), index]),
);

export function getStaffOrderIndex(name: string) {
  const normalized = normalizeStaffName(name);
  const orderName = STAFF_NAME_ALIASES[normalized] ?? normalized;
  return staffOrderByName.get(orderName) ?? UNKNOWN_STAFF_ORDER;
}

export function getStaffDisplayNumber(name: string) {
  const order = getStaffOrderIndex(name);
  return order === UNKNOWN_STAFF_ORDER ? null : order + 1;
}

export function getStaffSectionId(name: string): StaffSectionId {
  const normalized = normalizeStaffName(name);
  if (ADMIN_STAFF_NAMES.has(normalized)) return "admin";

  const order = getStaffOrderIndex(name);
  if (order <= IT_REGISTER_END_INDEX) return "it-register";
  if (order !== UNKNOWN_STAFF_ORDER) return "architect";

  return "admin";
}

export function isStaffInSection(name: string, sectionId: StaffSectionId) {
  return getStaffSectionId(name) === sectionId;
}

export function sortByStaffNameOrder<T extends { name: string; order?: number }>(items: T[]) {
  return [...items].sort((a, b) => {
    const sectionA = STAFF_SECTION_TABS.findIndex((tab) => tab.id === getStaffSectionId(a.name));
    const sectionB = STAFF_SECTION_TABS.findIndex((tab) => tab.id === getStaffSectionId(b.name));
    if (sectionA !== sectionB) return sectionA - sectionB;

    const orderA = getStaffOrderIndex(a.name);
    const orderB = getStaffOrderIndex(b.name);

    if (orderA !== orderB) return orderA - orderB;
    if (orderA === UNKNOWN_STAFF_ORDER) {
      return (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name);
    }
    return 0;
  });
}
