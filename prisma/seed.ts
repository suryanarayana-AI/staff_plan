import { PrismaClient } from "@prisma/client";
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

  // Create employees from the staff source list
  const employees = [
    { name: "Margi", position: "IT / Projektplanung" },
    { name: "Eryan", position: "IT / Projektplanung" },
    { name: "Marta", position: "IT / Projektplanung" },
    { name: "Gunawan", position: "IT / Projektplanung" },
    { name: "Harum", position: "IT / Projektplanung" },
    { name: "Risma", position: "IT / Projektplanung" },
    { name: "Satria", position: "IT / Projektplanung" },
    { name: "Sinta", position: "IT / Projektplanung" },
    { name: "Agus", position: "IT / Projektplanung" },
    { name: "Sigit", position: "Kepala Coordinator" },
    { name: "Tri Eko", position: "Kepala Coordinator" },
    { name: "Celia", position: "Wakil Kepala Coordinator" },
    { name: "Ngurah", position: "Wakil Kepala Coordinator" },
    { name: "Wisnu", position: "Coordinator Baru" },
    { name: "Asri", position: "Coordinator Baru" },
    { name: "Angga", position: "Coordinator" },
    { name: "Reinard", position: "Coordinator" },
    { name: "Rika", position: "Coordinator Baru" },
    { name: "Nana", position: "Arsitek" },
    { name: "Ajas", position: "Coordinator" },
    { name: "Desuka", position: "Coordinator" },
    { name: "Rion", position: "Finishing Coordinator" },
    { name: "Puja", position: "Arsitek" },
    { name: "Fernando", position: "Arsitek" },
    { name: "Viko", position: "Finishing Coordinator" },
    { name: "Indah", position: "Coordinator" },
    { name: "Pramesti", position: "Finishing Coordinator" },
    { name: "Micho", position: "Coordinator" },
    { name: "Danan", position: "Coordinator" },
    { name: "Susila", position: "Coordinator" },
    { name: "Esa", position: "Coordinator" },
    { name: "Ayu", position: "Arsitek" },
    { name: "Sudiarmana", position: "Coordinator" },
    { name: "Made Adi", position: "Coordinator" },
    { name: "Satya", position: "Coordinator Baru" },
    { name: "Juniarta", position: "Coordinator" },
    { name: "Dwi", position: "Coordinator" },
    { name: "Desak", position: "Arsitek" },
    { name: "Alink", position: "Coordinator" },
    { name: "Fajar", position: "Arsitek" },
    { name: "Prasetya", position: "Coordinator Baru" },
    { name: "Lestari", position: "Arsitek" },
    { name: "Budi", position: "Arsitek" },
    { name: "Shogun", position: "Arsitek" },
    { name: "Irawan", position: "Arsitek" },
    { name: "Kevin", position: "Arsitek" },
    { name: "Semara", position: "Arsitek" },
    { name: "Wiguna", position: "Coordinator Baru" },
    { name: "Awan", position: "Arsitek" },
    { name: "Wirawan", position: "Arsitek" },
    { name: "Dwita", position: "Arsitek" },
    { name: "Mangde", position: "Arsitek" },
    { name: "Beni", position: "Arsitek" },
    { name: "Edy", position: "Arsitek" },
    { name: "Wicaksana", position: "Arsitek" },
    { name: "Subudi", position: "Arsitek" },
    { name: "Ryan", position: "Arsitek" },
    { name: "Adinda", position: "Arsitek" },
    { name: "Wahyu", position: "Arsitek" },
    { name: "Puji", position: "Arsitek" },
    { name: "Febby", position: "Arsitek" },
    { name: "Gus Adhi", position: "Arsitek" },
    { name: "Galih", position: "Arsitek" },
    { name: "Putu Tri", position: "Arsitek" },
    { name: "Sukmayadi", position: "Arsitek" },
    { name: "Dayu", position: "Arsitek" },
    { name: "Turah", position: "Arsitek" },
    { name: "Ivan", position: "Arsitek" },
    { name: "Oman", position: "Arsitek" },
    { name: "Arya", position: "Arsitek" },
    { name: "Haris", position: "Arsitek" },
    { name: "Alit", position: "Training" },
    { name: "Shintya", position: "Training" },
    { name: "Bagas", position: "Training" },
    { name: "Lisa", position: "Training" },
    { name: "Febry", position: "Training" },
    { name: "Giantini", position: "Training" },
    { name: "Ema", position: "Training" },
    { name: "Wijaya", position: "Training" },
  ];
  const employeeAliases: Record<string, string[]> = {
    Marta: ["Martha"],
    "Tri Eko": ["Eko"],
    Desuka: ["De Suka"],
    "Gus Adhi": ["Gusadhi"],
  };
  const existingEmployees = await prisma.employee.findMany();

  for (let i = 0; i < employees.length; i++) {
    const employee = employees[i];
    const aliases = employeeAliases[employee.name] || [];
    const existing =
      existingEmployees.find((e) => e.name === employee.name) ||
      existingEmployees.find((e) => aliases.includes(e.name));

    if (existing) {
      await prisma.employee.update({
        where: { id: existing.id },
        data: { name: employee.name, position: employee.position, order: i },
      });
    } else {
      await prisma.employee.create({
        data: { name: employee.name, position: employee.position, order: i },
      });
    }
  }
  await prisma.employee.deleteMany({
    where: { name: { notIn: employees.map((employee) => employee.name) } },
  });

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
