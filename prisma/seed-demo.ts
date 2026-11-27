/**
 * Demodaten mit FIKTIVEN Personen (nur für Test/Schulung, SEED_DEMO=true).
 * Mitarbeiter "Max Muster" entspricht rechnerisch der Referenzabrechnung
 * (Minijob, 36 Std × 15,04 €).
 */
import type { PrismaClient } from "../src/generated/prisma/client";
import { encryptString } from "../src/lib/crypto";

export async function seedDemo(prisma: PrismaClient) {
  if (await prisma.employee.findFirst({ where: { personnelNumber: "90001" } })) return;
  const kbs = await prisma.healthInsurer.upsert({
    where: { name: "Knappschaft (Demo)" },
    create: { name: "Knappschaft (Demo)", betriebsnummer: "98000006", additionalRate: 2.7, u1Rate: 0, u2Rate: 0 },
    update: {},
  });
  const aok = await prisma.healthInsurer.upsert({
    where: { name: "Beispiel-Krankenkasse (Demo)" },
    create: { name: "Beispiel-Krankenkasse (Demo)", additionalRate: 2.9, u1Rate: 2.8, u2Rate: 0.65 },
    update: {},
  });

  await prisma.employee.create({
    data: {
      personnelNumber: "90001", firstName: "Max", lastName: "Muster", birthDate: new Date("1995-12-31"),
      street: "Musterstraße 1", zip: "65929", city: "Frankfurt am Main", department: "Objektschutz", jobTitle: "Sicherheitsmitarbeiter",
      entryDate: new Date("2026-03-01"),
      taxData: { create: { taxIdEnc: encryptString("12345678901"), taxClass: 1, denomination: "--", federalState: "HE", minijobFlatTax: true } },
      socialInsurance: { create: { svNumberEnc: encryptString("12311295M001"), healthInsurerId: kbs.id, kvAdditionalRate: 0, kvKey: "6", rvKey: "1", avKey: "0", pvKey: "0", personGroup: "109" } },
      bankAccount: { create: { accountHolder: "Max Muster", ibanEnc: encryptString("DE02120300000000202051"), bic: "BYLADEM1001", bankName: "Demobank" } },
      employments: { create: { validFrom: new Date("2026-03-01"), employmentType: "MINIJOB", payType: "HOURLY", hourlyWage: 15.04, weeklyHours: 9, vacationDaysPerYear: 8 } },
    },
  });
  await prisma.employee.create({
    data: {
      personnelNumber: "90002", firstName: "Erika", lastName: "Beispiel", birthDate: new Date("1988-04-12"),
      street: "Beispielweg 5", zip: "60311", city: "Frankfurt am Main", department: "Verwaltung", jobTitle: "Sachbearbeiterin",
      entryDate: new Date("2024-01-01"),
      taxData: { create: { taxIdEnc: encryptString("98765432109"), taxClass: 1, childAllowances: 1, denomination: "ev", federalState: "HE", minijobFlatTax: false } },
      socialInsurance: { create: { svNumberEnc: encryptString("12120488B002"), healthInsurerId: aok.id, kvAdditionalRate: 2.9, numberOfChildren: 1, childrenUnder25: 1 } },
      bankAccount: { create: { accountHolder: "Erika Beispiel", ibanEnc: encryptString("DE89370400440532013000"), bic: "COBADEFFXXX", bankName: "Demobank" } },
      employments: { create: { validFrom: new Date("2024-01-01"), employmentType: "VOLLZEIT", payType: "SALARY", monthlySalary: 3400, weeklyHours: 40, vacationDaysPerYear: 30 } },
    },
  });
  console.log("  Demodaten angelegt (fiktive Mitarbeiter 90001, 90002)");
}
