import type { ChannelWebhookEvent, Conversation, Order, Product, WorkspaceProfile } from '../types';
import { calculateOrderTotals } from './commerce';
import type { FraudCheckResult } from './fraudCheck';
import type { OrderFields } from './aiCatalogContext';

export interface PendingWebhookSyncItem {
  id: string;
  channel: ChannelWebhookEvent['channel'];
  inboxChannel: Conversation['channel'];
  senderName: string;
  externalSenderId?: string;
  pageId?: string;
  threadId?: string;
  quotedTotal?: number;
  incomingText: string;
  replyText: string;
  intent: string;
  matchedProductId: string;
  matchedProductName: string;
  needsHumanTransfer: boolean;
  handoffReason: string;
  extractedOrder?: OrderFields & { productId?: string };
  fraudCheck?: FraudCheckResult;
  orderDecision?: 'auto_create' | 'hold_admin_review' | 'hold_fraud_alert' | 'none';
  orderNumber?: string;
  signedMeta?: boolean;
  replyLanguage?: 'bn' | 'en';
  outboundDispatched?: boolean;
  createdAt: string;
}

export function socialOrder(item: PendingWebhookSyncItem, customerId: string, ownerId: string,
  product: Pick<Product, 'id' | 'stock' | 'price' | 'name'> | undefined, workspace: WorkspaceProfile): Order | undefined {
  const fields = item.extractedOrder;
  const risk = item.fraudCheck;
  if (workspace.adminReviewEnabled || !fields?.isComplete || !risk?.passesThreshold || item.orderDecision !== 'auto_create' ||
      !product || product.id !== fields.productId || product.stock < fields.quantity ||
      fields.quantity < 1 || !Number.isInteger(fields.quantity) || !fields.address || !fields.customerName ||
      !/^01[3-9]\d{8}$/.test(fields.phone) || risk.phone !== fields.phone) return;
  const { quantity, address, customerName, phone, size } = fields;
  const { subtotal, deliveryCharge, totalAmount } = calculateOrderTotals(
    product.price, quantity, address, workspace.deliveryInsideDhaka, workspace.deliveryOutsideDhaka);
  if (item.quotedTotal !== undefined && item.quotedTotal !== totalAmount) return;
  return {
    id: 'ord_' + item.id, ownerId, orderNumber: item.orderNumber || 'WH-' + item.id.slice(-10),
    customerId, customerName, phone, address, productId: product.id, quantity,
    itemsSummary: `${product.name}${size ? ' (' + size + ')' : ''} x ${quantity}`.slice(0, 400),
    subtotal, deliveryCharge, totalAmount, status: 'pending', courierProvider: 'none',
    trackingId: '', paymentMethod: 'cod', fraudScore: risk.overallSuccessRate,
    sourceChannel: item.inboxChannel, createdAt: item.createdAt, updatedAt: item.createdAt,
    callStatus: workspace.autoCallEnabled ? 'pending_call' : 'not_required', callAttempts: 0,
    ...(workspace.autoCallEnabled && workspace.autoCallTestMode === false && !item.signedMeta
      ? { callStatus: 'failed' as const, callSummary: 'Meta signature unavailable. Check META_APP_SECRET.' } : {}),
  };
}

export function automaticCallRequest(order: Order, workspace: WorkspaceProfile, signedMeta: boolean) {
  if (order.status !== 'pending' || order.callStatus !== 'pending_call' || order.callAttempts ||
      !workspace.autoCallEnabled || workspace.autoCallTestMode !== false || !signedMeta) return;
  return {
    automatic: true, testMode: false, orderId: order.id, orderNumber: order.orderNumber,
    customerName: order.customerName, phone: order.phone, address: order.address,
    itemsSummary: order.itemsSummary, totalAmount: order.totalAmount, paymentMethod: order.paymentMethod,
    businessName: workspace.businessName, voiceProvider: workspace.voiceCallProvider || 'bd_obd',
    voiceGender: workspace.voiceGender, voiceName: workspace.voiceName, voiceEngine: workspace.voiceEngine,
    voiceStylePreset: workspace.voiceStylePreset, voiceStylePrompt: workspace.voiceStylePrompt,
    customVoiceId: workspace.customVoiceId,
    customTemplates: { voiceGreetingBn: workspace.voiceGreetingBn, voiceDetailsBn: workspace.voiceDetailsBn,
      voicePromptBn: workspace.voicePromptBn },
  };
}

export type CallResult = { source?: 'messenger' | 'browser' | 'manual'; orderId: string; orderNumber: string; decision: 'confirmed' | 'cancelled' | 'no_answer' | 'review'; summary: string };

export function callResultPatch(order: Order, result: CallResult): Partial<Order> | undefined {
  if (order.status !== 'pending' || (!result.source && order.callStatus !== 'calling') ||
      result.orderId !== order.id || result.orderNumber !== order.orderNumber) return;
  if (result.decision === 'review') {
    if (order.callSummary === result.summary) return;
    return {status:'pending',callStatus:'not_required',callSummary:result.summary};
  }
  return { status: result.decision === 'no_answer' ? 'pending' : result.decision,
    callStatus: result.source ? 'not_required' : result.decision, callSummary: result.summary.slice(0, 400) };
}
