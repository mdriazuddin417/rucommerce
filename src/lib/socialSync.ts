import { doc, increment, runTransaction, type Firestore, type Transaction } from 'firebase/firestore';
import type { AdminNotification, ChannelWebhookEvent, ChatMessage, Conversation, Customer, Order, Product, WorkspaceProfile } from '../types';
import { callResultPatch, socialOrder, type CallResult, type PendingWebhookSyncItem } from '../utils/socialOrder';

function data<T extends { id: string }>({ id: _id, ...fields }: T) { return fields; }

// The event document is the receipt. Commit both messages, stock and any pending
// order together so a second tab or a lost ack cannot start a second call.
export async function saveSocialTurn(db: Firestore | null, ownerId: string, item: PendingWebhookSyncItem,
  workspace: WorkspaceProfile, knownThread?: Conversation, localProduct?: Product) {
  const apply = async (tx?: Transaction) => {
    const ref = (collection: string, id: string) => doc(db!, 'users', ownerId, collection, id);
    if (tx && (await tx.get(ref('channel_events', item.id))).exists()) return;
    let previous = knownThread;
    const channel = item.inboxChannel;
    const now = item.createdAt;
    const name = item.senderName.trim().slice(0, 120) || 'Customer';
    const suffix = item.threadId ? 'meta_' + item.threadId : item.id;
    const convId = previous?.id || 'conv_' + suffix;
    if (tx && !previous && item.threadId) {
      const existing = await tx.get(ref('conversations', convId));
      if (existing.exists()) previous = { ...existing.data(), id: convId } as Conversation;
    }
    const customerId = previous?.customerId || 'cust_' + suffix;
    const productId = item.extractedOrder?.productId;
    let product = localProduct;
    if (tx && productId) {
      const snap = await tx.get(ref('products', productId));
      product = snap.exists() ? { ...snap.data(), id: productId } as Product : undefined;
    }
    const order = socialOrder(item, customerId, ownerId, product, workspace);
    const stock = order && product ? product.stock - order.quantity : undefined;
    const held = Boolean(item.extractedOrder && !order);
    const event: ChannelWebhookEvent = {
      id: item.id, ownerId, channel: item.channel, senderName: name, incomingText: item.incomingText,
      replyText: item.replyText, intent: item.intent, matchedProductName: item.matchedProductName.slice(0, 160),
      needsHumanTransfer: held || item.needsHumanTransfer, source: 'webhook',
      outboundDispatched: Boolean(item.outboundDispatched), createdAt: now,
    };
    const conv: Conversation = {
      id: convId, customerId, ownerId, customerName: previous?.customerName || name, channel,
      createdAt: previous?.createdAt || now, updatedAt: now, lastMessage: item.replyText.slice(0, 480),
      status: event.needsHumanTransfer ? 'human_needed' : 'ai_active', unreadCount: 1, intent: item.intent.slice(0, 40),
      handoffReason: item.handoffReason.slice(0, 240),
    };
    const messages: ChatMessage[] = [
      { id: 'in_' + item.id, ownerId, sender: 'customer', type: 'text', text: item.incomingText, createdAt: now },
      { id: 'out_' + item.id, ownerId, sender: 'ai', type: 'text', text: item.replyText,
        detectedIntent: item.intent, createdAt: new Date(Date.parse(now) + 1).toISOString() },
    ];
    const customer: Customer | undefined = previous ? undefined : {
      id: customerId, ownerId, name, channel, phone: order?.phone || '', address: order?.address.slice(0, 300) || '',
      totalOrders: order ? 1 : 0, totalSpent: order?.totalAmount || 0, tags: 'New Lead',
      notes: '', aiSummary: '', createdAt: now, updatedAt: now, lastMessageAt: now,
    };
    let notification: AdminNotification | undefined;
    const fields = item.extractedOrder;
    if (held && fields) {
      const fraud = item.orderDecision === 'hold_fraud_alert';
      notification = {
        id: 'hold_' + item.id, ownerId, status: 'unread', type: fraud ? 'fraud_alert' : 'order_hold',
        title: fraud ? 'Webhook order held for courier review' : item.orderDecision === 'hold_admin_review'
          ? 'Admin review requested' : 'Check product availability and order details',
        message: `${fields.customerName} · ${fields.productName} × ${fields.quantity} · ${fields.phone}`,
        customerName: fields.customerName, phone: fields.phone, address: fields.address, productId: productId || '',
        productName: fields.productName.slice(0, 160), quantity: fields.quantity, size: fields.size,
        itemsSummary: `${fields.productName} ${fields.size} × ${fields.quantity}`, sourceChannel: channel,
        successRate: item.fraudCheck?.overallSuccessRate || 0, createdAt: now, updatedAt: now,
        courierSummary: item.fraudCheck?.couriers.map(c => `${c.label} ${c.successRate}%`).join(' · ') || '',
      };
    }
    if (tx) {
      tx.set(ref('channel_events', event.id), data(event));
      if (customer) tx.set(ref('customers', customerId), data(customer));
      tx.set(ref('conversations', convId), data(conv));
      for (const msg of messages) tx.set(doc(ref('conversations', convId), 'messages', msg.id), data(msg));
      if (order) {
        if (!customer) tx.update(ref('customers', customerId), {
          totalOrders: increment(1), totalSpent: increment(order.totalAmount),
          phone: order.phone, address: order.address, updatedAt: now,
        });
        tx.set(ref('orders', order.id), data(order));
        tx.update(ref('products', order.productId), { stock, updatedAt: now });
      }
      if (notification) tx.set(ref('notifications', notification.id), data(notification));
    }
    return { conv, messages, customer, order, stock, event, notification };
  };
  return db ? runTransaction(db, apply) : apply();
}

export async function saveCallResult(db: Firestore, ownerId: string, result: CallResult) {
  return runTransaction(db, async tx => {
    const ref = doc(db, 'users', ownerId, 'orders', result.orderId);
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const order = { ...snap.data(), id: snap.id } as Order;
    const patch = callResultPatch(order, result);
    if (!patch) return;
    const updatedAt = new Date().toISOString();
    let stock: number | undefined;
    if (patch.status === 'cancelled' && order.productId) {
      const product = doc(db, 'users', ownerId, 'products', order.productId);
      const previous = await tx.get(product);
      if (previous.exists()) {
        stock = Number(previous.data().stock) + order.quantity;
        tx.update(product, { stock, updatedAt });
      }
    }
    let notification: AdminNotification | undefined;
    if (result.decision === 'review' || result.decision === 'no_answer') {
      notification = {
        id:'review_' + order.id, ownerId, type:'handoff', status:'unread',
        title:result.decision === 'review' ? 'ক্রেতা সাহায্য চেয়েছেন · Customer requested help' : 'কলের উত্তর মেলেনি · Review order',
        message:[order.orderNumber,order.customerName,order.itemsSummary].join(' · '),
        customerName:order.customerName, phone:order.phone, address:order.address,
        productId:order.productId || '', productName:'', quantity:order.quantity, size:'',
        itemsSummary:order.itemsSummary, sourceChannel:order.sourceChannel,
        successRate:order.fraudScore ?? 0, courierSummary:'', createdAt:updatedAt, updatedAt,
      };
      tx.set(doc(db,'users',ownerId,'notifications',notification.id),data(notification));
    }
    tx.update(ref, { ...patch, updatedAt });
    return { order: { ...order, ...patch, updatedAt }, stock, notification };
  });
}
