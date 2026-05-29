import { PrismaClient } from "../src/generated/prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  // Create admin user
  const hashedPassword = await bcrypt.hash("admin123", 10);
  await prisma.user.upsert({
    where: { email: "admin@staffplan.com" },
    update: {},
    create: {
      email: "admin@staffplan.com",
      password: hashedPassword,
      name: "Admin",
      role: "ADMIN",
    },
  });

  // Create manager
  await prisma.user.upsert({
    where: { email: "manager@staffplan.com" },
    update: {},
    create: {
      email: "manager@staffplan.com",
      password: await bcrypt.hash("manager123", 10),
      name: "Manager",
      role: "MANAGER",
    },
  });

  // Create sample employees
  const employees = [
    "Deny", "Margi", "Martha", "Eryan", "Gunawan", "Harum", "Risma",
    "Satria", "Eva", "Sinta", "Agus", "Sigit", "Tri Eko", "Celia",
    "Ngurah", "Wisnu", "Asri", "Angga", "Reinard", "Rika",
  ];

  for (let i = 0; i < employees.length; i++) {
    await prisma.employee.upsert({
      where: { id: `emp-${i}` },
      update: {},
      create: {
        id: `emp-${i}`,
        name: employees[i],
        position: i < 2 ? "Projektplanung" : i < 4 ? "IT Ingenieur" : "Register",
        order: i,
      },
    });
  }

  // Create sample projects
  const projects = [
    { code: "61_1216_4", name: "Seniorenwohnheim Egghölzli", location: "Bern", color: "#3B82F6" },
    { code: "61_1794_5", name: "ETH Hauptgebäude", location: "Zürich", color: "#10B981" },
    { code: "61_3096", name: "Seepark", location: "Meilen", color: "#8B5CF6" },
    { code: "61_3140", name: "BLKB-Hauptsitz", location: "Liestal", color: "#F59E0B" },
    { code: "61_3136", name: "Schulhaus", location: "Rüthi", color: "#EF4444" },
    { code: "61_3137", name: "Kirchgasse 24", location: "Kloten", color: "#EC4899" },
  ];

  for (const p of projects) {
    await prisma.project.upsert({
      where: { code: p.code },
      update: {},
      create: p,
    });
  }

  // Create sample assignments
  const projectRecords = await prisma.project.findMany();
  const employeeRecords = await prisma.employee.findMany({ orderBy: { order: "asc" } });

  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - today.getDay() + 1);

  for (let i = 0; i < Math.min(10, employeeRecords.length); i++) {
    const emp = employeeRecords[i];
    const proj = projectRecords[i % projectRecords.length];

    const start = new Date(monday);
    start.setDate(start.getDate() + (i % 3));
    const end = new Date(start);
    end.setDate(end.getDate() + 6 + (i % 5) * 3);

    await prisma.assignment.create({
      data: {
        employeeId: emp.id,
        projectId: proj.id,
        type: "PROJECT",
        startDate: start,
        endDate: end,
      },
    });
  }

  // Add some day offs
  for (let i = 3; i < 7; i++) {
    const emp = employeeRecords[i];
    const dayOffStart = new Date(monday);
    dayOffStart.setDate(dayOffStart.getDate() + 14 + i);
    const dayOffEnd = new Date(dayOffStart);
    dayOffEnd.setDate(dayOffEnd.getDate() + 1);

    await prisma.assignment.create({
      data: {
        employeeId: emp.id,
        type: "DAY_OFF",
        startDate: dayOffStart,
        endDate: dayOffEnd,
      },
    });
  }

  console.log("Seed completed!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
