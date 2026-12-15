import "server-only";
import { NotificationType, WorkspaceRole } from "@prisma/client";
import { requireWorkspaceRole } from "@/lib/authz/workspace";
import { prisma } from "@/lib/db/prisma";

export const NOTIFICATION_FEED_LIMIT = 20;

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationFeedDto {
  items: NotificationDto[];
  unreadCount: number;
}

/**
 * FR-100/FR-101: the bell shows the signed-in user's notifications for the
 * workspace they are currently working in. Both the list and the unread count
 * are filtered by workspace and recipient, so a member never sees another
 * workspace's or another member's feed.
 */
export async function getNotificationFeed(): Promise<NotificationFeedDto> {
  const session = await requireWorkspaceRole([
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.EDITOR,
    WorkspaceRole.VIEWER,
  ]);

  const recipient = {
    workspaceId: session.workspaceId,
    userId: session.userId,
  };

  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: recipient,
      orderBy: { createdAt: "desc" },
      take: NOTIFICATION_FEED_LIMIT,
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        href: true,
        readAt: true,
        createdAt: true,
      },
    }),
    prisma.notification.count({
      where: { ...recipient, readAt: null },
    }),
  ]);

  return {
    items: notifications.map((notification) => ({
      ...notification,
      readAt: notification.readAt ? notification.readAt.toISOString() : null,
      createdAt: notification.createdAt.toISOString(),
    })),
    unreadCount,
  };
}

/**
 * Scoping by workspace and recipient means an id from another workspace
 * matches nothing instead of failing loudly, which keeps the endpoint from
 * confirming that a foreign notification exists.
 */
export async function markNotificationRead(
  notificationId: string
): Promise<number> {
  const session = await requireWorkspaceRole([
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.EDITOR,
    WorkspaceRole.VIEWER,
  ]);

  const result = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      readAt: null,
    },
    data: { readAt: new Date() },
  });

  return result.count;
}

export async function markAllNotificationsRead(): Promise<number> {
  const session = await requireWorkspaceRole([
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.EDITOR,
    WorkspaceRole.VIEWER,
  ]);

  const result = await prisma.notification.updateMany({
    where: {
      workspaceId: session.workspaceId,
      userId: session.userId,
      readAt: null,
    },
    data: { readAt: new Date() },
  });

  return result.count;
}
