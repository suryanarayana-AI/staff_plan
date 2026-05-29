import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // ─── 1. Skills (from Specialist Matrix Excel columns) ─────────
  const skillsData = [
    { name: "Decken", category: "3D Modeling", order: 1 },
    { name: "Wände", category: "3D Modeling", order: 2 },
    { name: "Dach", category: "3D Modeling", order: 3 },
    { name: "Slanted Obj", category: "3D Modeling", order: 4 },
    { name: "Türen", category: "3D Modeling", order: 5 },
    { name: "Fenster", category: "3D Modeling", order: 6 },
    { name: "Einrichtung", category: "3D Modeling", order: 7 },
    { name: "Treppe", category: "3D Modeling", order: 8 },
    { name: "Geländer", category: "3D Modeling", order: 9 },
    { name: "Stahlkonstruktion", category: "3D Modeling", order: 10 },
    { name: "Leitungen", category: "3D Modeling", order: 11 },
    { name: "Fassade/Decoration", category: "3D Modeling", order: 12 },
    { name: "3D Terrain / Umgebung", category: "3D Modeling", order: 13 },
    { name: "IT", category: "IT / Tools", order: 14 },
    { name: "Register", category: "IT / Tools", order: 15 },
    { name: "Preparing", category: "Coordination", order: 16 },
    { name: "2D", category: "2D / Layout", order: 17 },
    { name: "Bemassung", category: "2D / Layout", order: 18 },
    { name: "Layout / Partner", category: "2D / Layout", order: 19 },
    { name: "Additional AC Tools", category: "IT / Tools", order: 20 },
    { name: "Import- & Export-Übersetzer", category: "IT / Tools", order: 21 },
    { name: "Kontrolle", category: "Coordination", order: 22 },
    { name: "Add-On", category: "IT / Tools", order: 23 },
    { name: "Werbung", category: "Other", order: 24 },
    { name: "Bibliotheken / Attribute", category: "IT / Tools", order: 25 },
    { name: "BIM Cloud", category: "IT / Tools", order: 26 },
  ];

  for (const s of skillsData) {
    await prisma.skill.upsert({
      where: { name: s.name },
      update: { category: s.category, order: s.order },
      create: { ...s, description: "" },
    });
  }
  console.log(`Seeded ${skillsData.length} skills`);

  // Get skill IDs for template roles
  const skills = await prisma.skill.findMany();
  const skillMap = new Map(skills.map((s) => [s.name, s.id]));

  // ─── 2. Budget Tiers (from Planning Checklist PDF) ────────────
  const tiersData = [
    { name: "Tier 1", minHours: 80, maxHours: 136, headcount: 3, order: 1 },
    { name: "Tier 2", minHours: 160, maxHours: 264, headcount: 4, order: 2 },
    { name: "Tier 3", minHours: 280, maxHours: 416, headcount: 5, order: 3 },
    { name: "Tier 4", minHours: 424, maxHours: 600, headcount: 6, order: 4 },
    { name: "Tier 5", minHours: 600, maxHours: 720, headcount: 7, order: 5 },
    { name: "Tier 6", minHours: 736, maxHours: 1120, headcount: 8, order: 6 },
  ];

  for (const t of tiersData) {
    await prisma.budgetTier.upsert({
      where: { name: t.name },
      update: { minHours: t.minHours, maxHours: t.maxHours, headcount: t.headcount },
      create: t,
    });
  }
  console.log(`Seeded ${tiersData.length} budget tiers`);

  // ─── 3. Templates for Tier 3 (280-416 jam, 5 orang) as example ─
  const tier3 = await prisma.budgetTier.findUnique({ where: { name: "Tier 3" } });
  if (tier3) {
    const templates = [
      {
        name: "Standar A",
        roles: [
          { roleName: "Koordinator, Jendela", skill: "Fenster", minRating: 3 },
          { roleName: "Atap", skill: "Dach", minRating: 3 },
          { roleName: "Tangga, Terrain", skill: "Treppe", minRating: 2 },
          { roleName: "Jendela, Fassad", skill: "Fassade/Decoration", minRating: 3 },
          { roleName: "Lantai, Einrichtung", skill: "Einrichtung", minRating: 2 },
        ],
      },
      {
        name: "Standar B",
        roles: [
          { roleName: "Koordinator, Jendela", skill: "Fenster", minRating: 3 },
          { roleName: "Atap, Lantai", skill: "Dach", minRating: 3 },
          { roleName: "Tangga, Einrichtung", skill: "Treppe", minRating: 2 },
          { roleName: "Jendela, Fassad", skill: "Fassade/Decoration", minRating: 3 },
          { roleName: "Lantai, Terrain, Einrichtung", skill: "Einrichtung", minRating: 2 },
        ],
      },
      {
        name: "Standar C",
        roles: [
          { roleName: "Koordinator, Atap", skill: "Dach", minRating: 3 },
          { roleName: "Atap", skill: "Dach", minRating: 2 },
          { roleName: "Tangga, Terrain", skill: "Treppe", minRating: 2 },
          { roleName: "Jendela, Fassad", skill: "Fassade/Decoration", minRating: 3 },
          { roleName: "Lantai, Einrichtung", skill: "Einrichtung", minRating: 2 },
        ],
      },
      {
        name: "Khusus A",
        roles: [
          { roleName: "Koordinator, Atap", skill: "Dach", minRating: 3 },
          { roleName: "Jendela, Fassad", skill: "Fassade/Decoration", minRating: 3 },
          { roleName: "Tangga, Terrain", skill: "Treppe", minRating: 2 },
          { roleName: "Lantai, Einrichtung", skill: "Einrichtung", minRating: 2 },
          { roleName: "Lantai, Einrichtung", skill: "Einrichtung", minRating: 2 },
        ],
      },
    ];

    for (const tmpl of templates) {
      const existing = await prisma.budgetTemplate.findFirst({
        where: { budgetTierId: tier3.id, name: tmpl.name },
      });
      if (!existing) {
        await prisma.budgetTemplate.create({
          data: {
            budgetTierId: tier3.id,
            name: tmpl.name,
            roles: {
              create: tmpl.roles.map((r, i) => ({
                roleName: r.roleName,
                requiredSkillId: skillMap.get(r.skill) || null,
                minRating: r.minRating,
                order: i,
              })),
            },
          },
        });
      }
    }
    console.log("Seeded Tier 3 templates with roles");
  }

  // ─── 4. Seed a template for Tier 1 as well ──────────────────
  const tier1 = await prisma.budgetTier.findUnique({ where: { name: "Tier 1" } });
  if (tier1) {
    const existing = await prisma.budgetTemplate.findFirst({ where: { budgetTierId: tier1.id } });
    if (!existing) {
      await prisma.budgetTemplate.create({
        data: {
          budgetTierId: tier1.id,
          name: "Standar A",
          roles: {
            create: [
              { roleName: "Koordinator, Jendela, Zusat", requiredSkillId: skillMap.get("Fenster") || null, minRating: 3, order: 0 },
              { roleName: "Atap, Lantai, Einrichtung", requiredSkillId: skillMap.get("Dach") || null, minRating: 2, order: 1 },
              { roleName: "Tangga, Terrain, Lantai", requiredSkillId: skillMap.get("Treppe") || null, minRating: 2, order: 2 },
            ],
          },
        },
      });
      console.log("Seeded Tier 1 Standar A template");
    }
  }

  console.log("Spec seed completed!");
}

main().catch(console.error).finally(() => prisma.$disconnect());
