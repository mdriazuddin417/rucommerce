import type { Channel, ChatMessage, Conversation } from '../types';

export function buildConversationThreadKey(channel: Channel, customerName: string): string {
  return `${channel}::${customerName.trim().toLowerCase()}`;
}

/**
 * Finds the single canonical conversation for a `(channel, customerName)` pair
 * regardless of resolved/active status so returning customers behave like real Messenger.
 */
export function findMatchingConversation(
  conversations: Conversation[],
  channel: Channel,
  customerName: string
): Conversation | undefined {
  const key = buildConversationThreadKey(channel, customerName);
  return conversations.find((c) => buildConversationThreadKey(c.channel, c.customerName) === key);
}

export interface MergedConversationResult {
  conversations: Conversation[];
  messages: Record<string, ChatMessage[]>;
  removedConvIds: string[];
  movedMessagesByConvId: Record<string, ChatMessage[]>;
  primaryUpdates: Conversation[];
}

/**
 * Merges duplicate conversations belonging to the exact same `(channel, customerName)`
 * into one continuous Messenger-style thread with chronologically ordered unique messages.
 */
export function mergeDuplicateConversations(
  conversations: Conversation[],
  messagesByConvId: Record<string, ChatMessage[]>
): MergedConversationResult {
  const groups = new Map<string, Conversation[]>();
  for (const cv of conversations) {
    // A Messenger display name may only contain the last four digits of a sender ID.
    const key = cv.id.startsWith('conv_meta_') ? cv.id : buildConversationThreadKey(cv.channel, cv.customerName);
    const list = groups.get(key) || [];
    list.push(cv);
    groups.set(key, list);
  }

  const mergedConversations: Conversation[] = [];
  const mergedMessages: Record<string, ChatMessage[]> = {};
  const removedConvIds: string[] = [];
  const movedMessagesByConvId: Record<string, ChatMessage[]> = {};
  const primaryUpdates: Conversation[] = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      const only = group[0];
      mergedConversations.push(only);
      mergedMessages[only.id] = [...(messagesByConvId[only.id] || [])].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
      continue;
    }

    // Sort newest-updated first; keep oldest created conversation or one with most messages as primary ID
    const byCreated = [...group].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const primary = byCreated[0];
    const primaryMsgIds = new Set((messagesByConvId[primary.id] || []).map((m) => m.id));

    const combinedRaw: ChatMessage[] = [];
    for (const cv of group) {
      const msgs = messagesByConvId[cv.id] || [];
      for (const m of msgs) {
        combinedRaw.push(m);
      }
    }

    combinedRaw.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    // Deduplicate identical messages arriving within 30 seconds of each other
    const deduped: ChatMessage[] = [];
    for (const m of combinedRaw) {
      const duplicate = deduped.some((existing) => {
        if (existing.id === m.id) return true;
        if (existing.sender !== m.sender) return false;
        if (existing.text.trim() !== m.text.trim()) return false;
        const diffMs = Math.abs(Date.parse(existing.createdAt) - Date.parse(m.createdAt));
        return Number.isFinite(diffMs) ? diffMs < 30_000 : existing.createdAt === m.createdAt;
      });
      if (!duplicate) {
        deduped.push(m);
        if (!primaryMsgIds.has(m.id)) {
          if (!movedMessagesByConvId[primary.id]) movedMessagesByConvId[primary.id] = [];
          movedMessagesByConvId[primary.id].push(m);
        }
      }
    }

    const byNewest = [...group].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const latestConv = byNewest[0];
    const latestMsg = deduped[deduped.length - 1];
    const activeStatus =
      group.find((c) => c.status === 'human_needed')?.status ||
      group.find((c) => c.status === 'ai_active')?.status ||
      latestConv.status;

    const mergedPrimary: Conversation = {
      ...primary,
      status: activeStatus,
      intent: latestConv.intent || primary.intent,
      handoffReason:
        group.find((c) => c.status === 'human_needed')?.handoffReason || latestConv.handoffReason || '',
      lastMessage: (latestMsg ? latestMsg.transcript || latestMsg.text : latestConv.lastMessage).slice(0, 480),
      unreadCount: Math.max(...group.map((c) => c.unreadCount || 0)),
      updatedAt: latestConv.updatedAt > primary.updatedAt ? latestConv.updatedAt : primary.updatedAt,
    };

    mergedConversations.push(mergedPrimary);
    mergedMessages[primary.id] = deduped;
    primaryUpdates.push(mergedPrimary);

    for (const cv of group) {
      if (cv.id !== primary.id) removedConvIds.push(cv.id);
    }
  }

  mergedConversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    conversations: mergedConversations,
    messages: mergedMessages,
    removedConvIds,
    movedMessagesByConvId,
    primaryUpdates,
  };
}

/**
 * Deduplicates orders caused by rapid webhook loops or repeated clicks
 * (matching customer phone within a 2-hour window).
 */
export function deduplicateOrders<T extends { id: string; phone?: string; createdAt: string }>(
  orders: T[]
): { orders: T[]; removedOrderIds: string[] } {
  const sorted = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const deduped: T[] = [];
  const removedOrderIds: string[] = [];

  for (const ord of sorted) {
    const cleanPhone = ord.phone ? ord.phone.replace(/\D/g, '').slice(-10) : '';
    const isDup = deduped.some((existing) => {
      if (existing.id === ord.id) return true;
      // Webhook order IDs are derived from Meta message IDs. Distinct purchases may share a phone.
      if (ord.id.startsWith('ord_evt_') || existing.id.startsWith('ord_evt_')) return false;
      const existingCleanPhone = existing.phone ? existing.phone.replace(/\D/g, '').slice(-10) : '';
      if (cleanPhone && existingCleanPhone && cleanPhone === existingCleanPhone) {
        const timeDiff = Math.abs(Date.parse(existing.createdAt) - Date.parse(ord.createdAt));
        return Number.isFinite(timeDiff) ? timeDiff < 7200000 : false;
      }
      return false;
    });
    if (isDup) {
      removedOrderIds.push(ord.id);
    } else {
      deduped.push(ord);
    }
  }

  return { orders: deduped, removedOrderIds };
}

/**
 * Deduplicates fraud alert notifications caused by rapid webhook loops
 * (matching customer phone within 24 hours).
 */
export function deduplicateNotifications<
  T extends { id: string; type?: string; phone?: string; createdAt: string }
>(notifications: T[]): {
  notifications: T[];
  removedNotifIds: string[];
} {
  const sorted = [...notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const deduped: T[] = [];
  const removedNotifIds: string[] = [];

  for (const notif of sorted) {
    if (notif.type !== 'fraud_alert') {
      deduped.push(notif);
      continue;
    }
    const cleanPhone = notif.phone ? notif.phone.replace(/\D/g, '').slice(-10) : '';
    const isDup = deduped.some((existing) => {
      if (existing.id === notif.id) return true;
      if (existing.type !== 'fraud_alert') return false;
      const existingCleanPhone = existing.phone ? existing.phone.replace(/\D/g, '').slice(-10) : '';
      if (cleanPhone && existingCleanPhone && cleanPhone === existingCleanPhone) {
        const timeDiff = Math.abs(Date.parse(existing.createdAt) - Date.parse(notif.createdAt));
        return Number.isFinite(timeDiff) ? timeDiff < 86400000 : true;
      }
      return false;
    });
    if (isDup) {
      removedNotifIds.push(notif.id);
    } else {
      deduped.push(notif);
    }
  }

  return { notifications: deduped, removedNotifIds };
}

