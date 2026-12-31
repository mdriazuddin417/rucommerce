export type LanguageCode = 'bn' | 'en';
export type Channel = 'messenger' | 'instagram' | 'whatsapp' | 'comment';
export type ConversationStatus = 'ai_active' | 'human_needed' | 'resolved';
export type OrderStatus = 'pending' | 'confirmed' | 'booked' | 'delivered' | 'cancelled';
export type CallConfirmationStatus =
  | 'not_required'
  | 'pending_call'
  | 'calling'
  | 'confirmed'
  | 'cancelled'
  | 'no_answer'
  | 'failed';
export type CourierProvider = 'none' | 'steadfast' | 'pathao' | 'redx';
export type PaymentMethod = 'cod' | 'bkash' | 'nagad';
export type KbCategory = 'faq' | 'shipping' | 'policy' | 'payment' | 'sizing';
export type FollowUpReason = 'price_inquiry' | 'pending_order' | 'post_delivery_review';
export type FollowUpStatus = 'pending' | 'sent' | 'converted' | 'skipped';
export type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';

export type SubscriptionPlan = 'payg' | 'starter' | 'growth' | 'pro';
export type BillingPaymentProvider = 'bkash' | 'nagad' | 'cash' | 'sandbox';
export type UserRole = 'super_admin' | 'admin';
export type MerchantAdminStatus = 'active' | 'suspended';

export interface MerchantAdmin {
  id: string;
  email: string;
  businessName: string;
  businessType: 'ecommerce' | 'service' | 'hybrid';
  subscriptionPlan: SubscriptionPlan;
  creditsAllocated: number;
  status: MerchantAdminStatus;
  allowedDomain?: string;
  productApiUrl?: string;
  linkedUid?: string;
  lastLoginAt?: string;
  nextBillingDate?: string;
  billingStatus?: 'current' | 'due' | 'overdue';
  monthlyFeeBdt?: number;
  autoSuspendOverdue?: boolean;
  createdBy?: string;
  createdByUser?: string;
  customModelKeyAllowed?: boolean;
  customModelApiKey?: string;
  customModelProvider?: 'gemini' | 'openai' | 'anthropic' | 'custom_endpoint';
  customModelEndpoint?: string;
  createdAt: string;
  updatedAt: string;
}

export type NavTab =
  | 'super_admin'
  | 'overview'
  | 'inbox'
  | 'orders'
  | 'inventory'
  | 'kb'
  | 'crm'
  | 'followups'
  | 'appointments'
  | 'integrations'
  | 'campaigns'
  | 'call_logs'
  | 'script_templates'
  | 'notifications'
  | 'accounting'
  | 'comment_triggers'
  | 'google_insights'
  | 'custom_model'
  | 'support_audit'
  | 'agent';

export interface WorkspaceProfile {
  ownerId: string;
  businessName: string;
  businessType: 'ecommerce' | 'service' | 'hybrid';
  agentTone: 'friendly' | 'professional' | 'sales';
  defaultLang: 'bn' | 'en' | 'banglish';
  autoReplyEnabled: boolean;
  creditsRemaining: number;
  totalRepliesUsed: number;
  costPerReply: number;
  deliveryInsideDhaka: number;
  deliveryOutsideDhaka: number;
  subscriptionPlan?: SubscriptionPlan;
  widgetKey?: string;
  allowedDomain?: string;
  productApiUrl?: string;
  productApiLastSyncAt?: string;
  channels?: import('./utils/channels').ChannelIntegrationsMap;
  fraudThreshold?: number;
  advanceChargeAmount?: number;
  soundAlertsEnabled?: boolean;
  pushAlertsEnabled?: boolean;
  bkashTestMode?: boolean;
  nagadTestMode?: boolean;
  smsTestMode?: boolean;
  adminReviewEnabled?: boolean;
  autoCallEnabled?: boolean;
  autoCallTestMode?: boolean;
  smsProvider?: import('./utils/bdProviders').BdSmsProviderId;
  voiceCallProvider?: import('./utils/bdProviders').BdVoiceProviderId;
  whatsappCatalogEnabled?: boolean;
  shopifyDomain?: string;
  wooCommerceUrl?: string;
  voiceGreetingBn?: string;
  voiceDetailsBn?: string;
  voicePromptBn?: string;
  voiceGender?: import('./utils/voiceProfiles').VoiceGender;
  voiceName?: import('./utils/voiceProfiles').GeminiPrebuiltVoiceName;
  voiceEngine?: import('./utils/voiceProfiles').VoiceEngine;
  voiceStylePreset?: string;
  voiceStylePrompt?: string;
  customVoiceId?: string;
  customVoiceLabel?: string;
  useCustomRecordingGreeting?: boolean;
  smsConfirmedTemplate?: string;
  smsCourierTemplate?: string;
  fraudNetworkOptIn?: boolean;
  productApiSyncInterval?: 'manual' | '1h' | '6h' | '24h';
  widgetPrimaryColor?: string;
  widgetPosition?: 'bottom-right' | 'bottom-left';
  widgetOffset?: number;
  widgetGreeting?: string;
  widgetLogoUrl?: string;
  widgetPrompts?: string;
  widgetAutoContext?: boolean;
  metaPixelId?: string;
  metaCapiEnabled?: boolean;
  metaCapiEvents?: string;
  outboundWebhookUrl?: string;
  outboundWebhookEnabled?: boolean;
  outboundWebhookEvents?: string;
  customModelKeyEnabled?: boolean;
  customModelApiKey?: string;
  customModelProvider?: 'gemini' | 'openai' | 'anthropic' | 'custom_endpoint';
  customModelEndpoint?: string;
  brandAppName?: string;
  prepaidBalanceBdt?: number;
  monthToDateSpendBdt?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  ownerId: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  costPrice?: number;
  stock: number;
  lowStockThreshold: number;
  sizes: string;
  color: string;
  imageUrl: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  address: string;
  channel: Channel;
  totalOrders: number;
  totalSpent: number;
  tags: string;
  notes: string;
  aiSummary: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  sender: 'customer' | 'ai' | 'human';
  type: 'text' | 'image' | 'voice';
  text: string;
  transcript?: string;
  imageUrl?: string;
  detectedIntent?: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  ownerId: string;
  customerId: string;
  customerName: string;
  channel: Channel;
  status: ConversationStatus;
  intent: string;
  lastMessage: string;
  unreadCount: number;
  handoffReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  ownerId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  phone: string;
  address: string;
  itemsSummary: string;
  productId: string;
  quantity: number;
  subtotal: number;
  deliveryCharge: number;
  totalAmount: number;
  status: OrderStatus;
  courierProvider: CourierProvider;
  trackingId: string;
  paymentMethod: PaymentMethod;
  advancePaymentStatus?: 'none' | 'pending' | 'verified';
  advanceTrxId?: string;
  fraudScore?: number;
  callStatus?: CallConfirmationStatus;
  callSummary?: string;
  callTranscript?: string;
  callAttempts?: number;
  lastCallAt?: string;
  codSettlementStatus?: 'pending' | 'settled' | 'rto_deducted';
  gatewayFee?: number;
  courierFee?: number;
  settledAt?: string;
  sourceChannel: Channel | 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeEntry {
  id: string;
  ownerId: string;
  category: KbCategory;
  question: string;
  answer: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FollowUp {
  id: string;
  ownerId: string;
  customerId: string;
  customerName: string;
  channel: Channel;
  reason: FollowUpReason;
  productRef: string;
  draftMessage: string;
  status: FollowUpStatus;
  scheduledFor: string;
  createdAt: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  ownerId: string;
  customerName: string;
  phone: string;
  serviceName: string;
  staffName: string;
  dateStr: string;
  timeStr: string;
  notes: string;
  fee: number;
  status: AppointmentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AiReplyResult {
  reply: string;
  transcript?: string;
  intent: string;
  needsHumanTransfer: boolean;
  handoffReason: string;
  matchedProductId: string;
  matchedProductName: string;
  extractedOrder: {
    customerName: string;
    phone: string;
    address: string;
    productId: string;
    productName: string;
    quantity: number;
    size: string;
    isComplete: boolean;
  };
  extractedAppointment: {
    customerName: string;
    phone: string;
    serviceName: string;
    dateStr: string;
    timeStr: string;
    isComplete: boolean;
  };
}

export type NotificationType = 'fraud_alert' | 'order_hold' | 'handoff' | 'system';
export type NotificationStatus = 'unread' | 'read' | 'approved' | 'rejected';

export interface AdminNotification {
  id: string;
  ownerId: string;
  type: NotificationType;
  title: string;
  message: string;
  customerName: string;
  phone: string;
  address: string;
  productId: string;
  productName: string;
  quantity: number;
  size: string;
  itemsSummary: string;
  sourceChannel: Channel | 'manual';
  successRate: number;
  courierSummary: string;
  status: NotificationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface QuickReplyItem {
  id: string;
  ownerId: string;
  label: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  actorEmail: string;
  action: string;
  targetType:
    | 'order'
    | 'product'
    | 'notification'
    | 'billing'
    | 'settings'
    | 'followup'
    | 'comment_trigger'
    | 'ticket'
    | 'blacklist'
    | 'broadcast';
  targetId?: string;
  summary: string;
  createdAt: string;
}

export interface ChannelWebhookEvent {
  id: string;
  ownerId: string;
  channel: import('./utils/channels').SocialChannelId;
  senderName: string;
  incomingText: string;
  replyText: string;
  intent?: string;
  matchedProductName?: string;
  needsHumanTransfer: boolean;
  source: 'webhook' | 'simulator';
  outboundDispatched: boolean;
  createdAt: string;
}

export interface BillingTopUpRequest {
  id: string;
  ownerId: string;
  packageId: string;
  credits: number;
  amountBdt: number;
  paymentProvider: BillingPaymentProvider;
  trxId: string;
  status: 'completed' | 'pending' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface CommentTrigger {
  id: string;
  ownerId: string;
  postId: string;
  keywords: string;
  productId: string;
  productName: string;
  dmTemplate: string;
  checkoutUrl: string;
  active: boolean;
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformInvoice {
  id: string;
  adminId: string;
  merchantEmail: string;
  businessName: string;
  plan: SubscriptionPlan;
  baseAmountBdt: number;
  vatAmountBdt: number;
  totalBdt: number;
  status: 'paid' | 'due' | 'overdue';
  dueDate: string;
  paidAt?: string;
  paymentProvider?: BillingPaymentProvider;
  trxId?: string;
  billingPeriod?: string;
  meteredSpendBdt?: number;
  prepaidAppliedBdt?: number;
  modelSource?: 'platform' | 'custom_byok';
  createdAt: string;
  updatedAt: string;
}

export interface PlatformBroadcast {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'maintenance' | 'feature';
  targetPlan: 'all' | SubscriptionPlan;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FraudBlacklistEntry {
  phoneHash: string;
  maskedPhone: string;
  reason: string;
  riskScore: number;
  reportCount: number;
  reportedByShopCount: number;
  status: 'active' | 'disputed' | 'cleared';
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketReply {
  id: string;
  senderRole: 'admin' | 'super_admin';
  senderEmail: string;
  message: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ownerId: string;
  merchantEmail: string;
  businessName: string;
  subject: string;
  category: 'billing' | 'courier' | 'ai_agent' | 'gateway' | 'other';
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'resolved';
  replies: SupportTicketReply[];
  createdAt: string;
  updatedAt: string;
}

export interface TenantGatewayUsage {
  ownerId: string;
  businessName: string;
  subscriptionPlan: SubscriptionPlan;
  subscriptionMrrBdt: number;
  muthofunCalls: number;
  bdbulkSmsSent: number;
  bdcourierChecks: number;
  geminiReplies: number;
  updatedAt: string;
}

