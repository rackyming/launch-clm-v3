import "./load-env";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/server/password";
import { backfillContractCenters, backfillHomeCenters, bindUnscopedEntities, upsertCenterDefinitions } from "./provision-centers";

const prisma = new PrismaClient();

async function main() {
  await upsertCenterDefinitions(prisma);
  const bound = await bindUnscopedEntities(prisma);
  const contracts = await backfillContractCenters(prisma);
  const homes = await backfillHomeCenters(prisma);
  const password = process.env.BOOTSTRAP_PASSWORD || "";
  let passwords = 0;
  if (password.length >= 8) {
    const users = await prisma.user.findMany({ where: { passwordHash: "" } });
    for (const user of users) {
      const next = hashPassword(password);
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: next.hash, passwordSalt: next.salt } });
      passwords += 1;
    }
  }
  const missing = await prisma.user.count({ where: { passwordHash: "" } });
  console.log(JSON.stringify({ boundEntities: bound, contracts, homes, passwordsSet: passwords, usersWithoutPassword: missing }, null, 2));
  if (missing > 0 && password.length < 8) {
    console.log("仍有用户没有密码。设置 BOOTSTRAP_PASSWORD（至少 8 位）后重跑本脚本，且只填充空密码。");
  }
}

main().finally(() => prisma.$disconnect());
