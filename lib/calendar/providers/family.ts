import { db } from "@/lib/db";
import { ensureFamilySchema } from "@/lib/db/ensure-family-schema";
import { buildSystemItem } from "@/lib/calendar/helpers";
import type { CalendarItem } from "@/lib/calendar/types";
import { canAccess } from "@/lib/permissions/access";
import { familyMemberFilter } from "@/lib/permissions/scoped-queries";
import type { UserContext } from "@/lib/permissions/types";
import { formatDate } from "@/lib/format";
import { FAMILY_MEMBERS_PATH } from "@/lib/family/constants";
import {
  familyExpiryReminderCalendarDate,
  familyExpiryReminderQueryHorizon,
  isInFamilyExpiryReminderWindow,
  isPassportDocumentType,
  isPassportIdType,
} from "@/lib/family/helpers";

export async function getFamilyKycCalendarItems(ctx: UserContext): Promise<CalendarItem[]> {
  if (!canAccess(ctx, "FAMILY_MEMBERS")) return [];

  await ensureFamilySchema();

  const now = new Date();
  const horizon = familyExpiryReminderQueryHorizon(now);

  const members = await db.familyMember.findMany({
    where: {
      ...familyMemberFilter(ctx),
      deceased: false,
      OR: [
        { idExpiryDate: { not: null, lte: horizon } },
        {
          documents: {
            some: {
              expiryDate: { not: null, lte: horizon },
            },
          },
        },
      ],
    },
    select: {
      id: true,
      fullName: true,
      idType: true,
      idExpiryDate: true,
      documents: {
        where: { expiryDate: { not: null, lte: horizon } },
        select: { id: true, documentType: true, expiryDate: true },
        take: 10,
      },
    },
    take: 50,
    orderBy: { idExpiryDate: "asc" },
  });

  const items: CalendarItem[] = [];

  for (const member of members) {
    if (
      member.idExpiryDate &&
      isInFamilyExpiryReminderWindow(member.idExpiryDate, { idType: member.idType, now })
    ) {
      const passport = isPassportIdType(member.idType);
      items.push(
        buildSystemItem({
          id: `system:family-kyc-id:${member.id}`,
          kind: "FAMILY_KYC_EXPIRY",
          module: "FAMILY_MEMBERS",
          title: member.fullName,
          subtitle: passport
            ? `Passport renewal reminder · expires ${formatDate(member.idExpiryDate)}`
            : "ID document expiry",
          date: familyExpiryReminderCalendarDate(member.idExpiryDate, { idType: member.idType }),
          href: `${FAMILY_MEMBERS_PATH}/${member.id}`,
        }),
      );
    }

    for (const doc of member.documents) {
      if (
        !doc.expiryDate ||
        !isInFamilyExpiryReminderWindow(doc.expiryDate, { documentType: doc.documentType, now })
      ) {
        continue;
      }

      const passport = isPassportDocumentType(doc.documentType);
      const idHandled =
        passport &&
        member.idExpiryDate &&
        member.idExpiryDate.getTime() === doc.expiryDate.getTime() &&
        isPassportIdType(member.idType);
      if (idHandled) continue;

      items.push(
        buildSystemItem({
          id: `system:family-kyc-doc:${doc.id}`,
          kind: "FAMILY_KYC_EXPIRY",
          module: "FAMILY_MEMBERS",
          title: member.fullName,
          subtitle: passport
            ? `Passport renewal reminder · expires ${formatDate(doc.expiryDate)}`
            : `KYC document expiry · ${doc.documentType}`,
          date: familyExpiryReminderCalendarDate(doc.expiryDate, { documentType: doc.documentType }),
          href: `${FAMILY_MEMBERS_PATH}/${member.id}`,
        }),
      );
    }
  }

  return items;
}