import { prisma } from "@/lib/prisma";

export async function createNotification(params: {
  userId: string;
  type: "approval" | "trip" | "system" | "support";
  title: string;
  message: string;
  linkUrl?: string;
}) {
  try {
    await prisma.notification.create({
      data: {
        userId: params.userId,
        type: params.type,
        title: params.title,
        message: params.message,
        linkUrl: params.linkUrl ?? null,
      },
    });
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}
