import type { NotificationCategory } from "@crm/domain";

export const notificationCategoryLabels: Record<
  NotificationCategory,
  {
    title: string;
    counted: string;
    description: string;
    status: string;
    tone: string;
  }
> = {
  invitations: {
    title: "Meetingmeghívások",
    counted: "meetingmeghívás",
    description: "Irodai meghívások és új jóváhagyást igénylő időpontok.",
    status: "Válaszra vár",
    tone: "invitation",
  },
  tasks: {
    title: "Mai ügyfélfeladatok",
    counted: "mai ügyfélfeladat",
    description: "Mára esedékes ügyfélfeladatok és utánkövetések.",
    status: "Határidős",
    tone: "task",
  },
  overdue: {
    title: "Lejárt ügyfélfeladatok",
    counted: "lejárt ügyfélfeladat",
    description: "Korábbi határidővel még elintézésre váró feladatok.",
    status: "Lejárt",
    tone: "task",
  },
  viewings: {
    title: "Megtekintések",
    counted: "megtekintés",
    description: "Mai megtekintések és kapcsolódó SMS-teendők.",
    status: "Intézendő",
    tone: "calendar",
  },
  office: {
    title: "Irodafoglalások",
    counted: "irodafoglalási értesítés",
    description: "Mai találkozók, foglalási változások és válaszok.",
    status: "Egyeztetés",
    tone: "office",
  },
  other: {
    title: "További értesítések",
    counted: "további értesítés",
    description: "Egyéb figyelmet igénylő CRM-események.",
    status: "Intézendő",
    tone: "calendar",
  },
};
