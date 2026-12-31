import { removeCustomerPurchase, restockOnDelete } from '../utils/orderDeletion';
import { saveSocialTurn, saveCallResult } from '../lib/socialSync';
import { automaticCallRequest, type PendingWebhookSyncItem, type CallResult } from '../utils/socialOrder';
import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  registerWithEmailPassword,
  reloadCurrentUser,
  resendCurrentUserVerification,
  sendPasswordReset,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  createSeedAppointments,
  createSeedCommentTriggers,
  createSeedConversations,
  createSeedCustomers,
  createSeedFollowUps,
  createSeedKb,
  createSeedMessages,
  createSeedOrders,
  createSeedProducts,
  createSeedWorkspace,
} from '../data/seed';
import {
  deduplicateNotifications,
  deduplicateOrders,
  findMatchingConversation,
  mergeDuplicateConversations,
} from '../utils/conversationThreads';
import type {
  AdminNotification,
  Appointment,
  AuditLogEntry,
  BillingPaymentProvider,
  BillingTopUpRequest,
  ChannelWebhookEvent,
  ChatMessage,
  CommentTrigger,
  Conversation,
  Customer,
  FollowUp,
  FraudBlacklistEntry,
  KnowledgeEntry,
  LanguageCode,
  MerchantAdmin,
  Order,
  PlatformBroadcast,
  PlatformInvoice,
  Product,
  QuickReplyItem,
  SubscriptionPlan,
  SupportTicket,
  SupportTicketReply,
  TenantGatewayUsage,
  UserRole,
  WorkspaceProfile,
} from '../types';
import { apiFetch } from '../lib/apiClient';
import { decrementStockSafe, sanitizeId } from '../utils/commerce';
import {
  calculateSaasInvoiceTotals,
  evaluateOverdueBilling,
  hashBdPhone,
  maskBdPhone,
} from '../utils/adminServices';
import { generateWidgetKey } from '../utils/productApi';
import {
  clampProductFieldsForStorage,
  normalizeSkuKey,
  planProductBatchUpsert,
  planProductDeduplication,
  sanitizeProductId,
} from '../utils/inventoryDedupe';
import { resolveInitialOrderState } from '../utils/voiceCalling';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  buildMerchantAdminRecord,
  emailToAdminDocId,
  isValidAdminEmail,
  normalizeAdminEmail,
  resolveUserAccess,
  type CreateMerchantAdminInput,
} from '../utils/rbac';
import { mapFirebaseAuthError } from '../utils/authErrors';

const SANDBOX_STORAGE_KEY = 'aipraktor_rbac_sandbox_v1';

function stripId<T extends { id?: string }>(record: T): Omit<T, 'id'> {
  const { id: _id, ...rest } = record;
  return rest;
}

export type AccessState =
  | 'loading'
  | 'signed_out'
  | 'email_unverified'
  | 'authorized'
  | 'suspended'
  | 'unauthorized';

export interface WorkspaceSnapshot {
  workspace: WorkspaceProfile;
  products: Product[];
  customers: Customer[];
  conversations: Conversation[];
  messages: Record<string, ChatMessage[]>;
  orders: Order[];
  kb: KnowledgeEntry[];
  followups: FollowUp[];
  appointments: Appointment[];
  notifications: AdminNotification[];
  quickReplies: QuickReplyItem[];
  auditLogs: AuditLogEntry[];
  channelEvents: ChannelWebhookEvent[];
  billingRequests: BillingTopUpRequest[];
  commentTriggers: CommentTrigger[];
}

interface SandboxStore {
  admins: MerchantAdmin[];
  tenants: Record<string, WorkspaceSnapshot>;
}

function createEmptyTenantSnapshot(ownerId: string, admin?: Partial<MerchantAdmin>): WorkspaceSnapshot {
  const now = new Date().toISOString();
  const validBusinessTypes = ['ecommerce', 'service', 'hybrid'] as const;
  const validPlans = ['payg', 'starter', 'growth', 'pro'] as const;
  const businessType =
    admin?.businessType && (validBusinessTypes as readonly string[]).includes(admin.businessType)
      ? admin.businessType
      : 'ecommerce';
  const subscriptionPlan =
    admin?.subscriptionPlan && (validPlans as readonly string[]).includes(admin.subscriptionPlan)
      ? admin.subscriptionPlan
      : 'payg';
  const creditsRemaining = Number.isFinite(Number(admin?.creditsAllocated))
    ? Math.max(0, Number(admin?.creditsAllocated))
    : 2000;
  const ws: WorkspaceProfile = {
    ownerId,
    businessName: (admin?.businessName || 'New E-Commerce Shop').trim().slice(0, 120) || 'New E-Commerce Shop',
    businessType,
    agentTone: 'friendly',
    defaultLang: 'bn',
    autoReplyEnabled: true,
    creditsRemaining,
    totalRepliesUsed: 0,
    costPerReply: 1.5,
    deliveryInsideDhaka: 70,
    deliveryOutsideDhaka: 130,
    subscriptionPlan,
    widgetKey: generateWidgetKey(),
    allowedDomain: String(admin?.allowedDomain || '').slice(0, 500),
    productApiUrl: String(admin?.productApiUrl || '').slice(0, 500),
    productApiLastSyncAt: '',
    autoCallEnabled: false,
    autoCallTestMode: true,
    smsProvider: 'bdbulksms',
    voiceCallProvider: 'bd_obd',
    brandAppName: 'RUcommerce',
    widgetLogoUrl: '/favicon.ico',
    createdAt: now,
    updatedAt: now,
  };
  return {
    workspace: ws,
    products: [],
    customers: [],
    conversations: [],
    messages: {},
    orders: [],
    kb: [],
    followups: [],
    appointments: [],
    notifications: [],
    quickReplies: [],
    auditLogs: [],
    channelEvents: [],
    billingRequests: [],
    commentTriggers: [],
  };
}

function createDemoRichSnapshot(ownerId: string): WorkspaceSnapshot {
  const now = new Date().toISOString();
  return {
    workspace: {
      ...createSeedWorkspace(ownerId),
      fraudThreshold: 75,
      advanceChargeAmount: 100,
      soundAlertsEnabled: true,
      pushAlertsEnabled: false,
      bkashTestMode: true,
      nagadTestMode: true,
      smsTestMode: true,
      autoCallEnabled: false,
      autoCallTestMode: true,
      smsProvider: 'bdbulksms',
      voiceCallProvider: 'bd_obd',
    },
    products: createSeedProducts(ownerId),
    customers: createSeedCustomers(ownerId),
    conversations: createSeedConversations(ownerId),
    messages: createSeedMessages(ownerId),
    orders: createSeedOrders(ownerId),
    kb: createSeedKb(ownerId),
    followups: createSeedFollowUps(ownerId),
    appointments: createSeedAppointments(ownerId),
    notifications: [
      {
        id: 'notif_demo_fraud_1',
        ownerId,
        type: 'fraud_alert',
        title: 'Low Courier Success Rate (44%)',
        message:
          'Order held automatically because customer phone 01711000000 is below the 75% delivery threshold.',
        customerName: 'Rashedul Islam',
        phone: '01711000000',
        address: 'Sector 11, Uttara, Dhaka',
        productId: 'prod_1',
        productName: 'Sage Cotton Kurti',
        quantity: 1,
        size: 'M',
        itemsSummary: 'Sage Cotton Kurti (Size M) x 1',
        sourceChannel: 'messenger',
        successRate: 44,
        courierSummary: 'Steadfast 43% (3/7) · Pathao 40% (2/5) · RedX 50% (2/4)',
        status: 'unread',
        createdAt: now,
        updatedAt: now,
      },
    ],
    quickReplies: [
      {
        id: 'qr_demo_1',
        ownerId,
        label: 'COD চার্জ নীতি',
        text: 'ঢাকার ভেতরে ডেলিভারি চার্জ ৭০ টাকা এবং বাইরে ১৩০ টাকা। সম্পূর্ণ ক্যাশ অন ডেলিভারি সুবিধা রয়েছে।',
        createdAt: now,
        updatedAt: now,
      },
    ],
    auditLogs: [
      {
        id: `${ownerId}_audit_demo_1`,
        ownerId,
        actorEmail: 'dhakacraft@gmail.com',
        action: 'order_fraud_held',
        targetType: 'notification',
        targetId: 'notif_demo_fraud_1',
        summary: 'Held risky COD order from 01711000000 (44% delivery rate < 75%)',
        createdAt: now,
      },
    ],
    channelEvents: [],
    billingRequests: [],
    commentTriggers: createSeedCommentTriggers(ownerId),
  };
}

function createInitialSandboxStore(): SandboxStore {
  const now = new Date().toISOString();
  const shop1 = buildMerchantAdminRecord(
    {
      email: 'dhakacraft@gmail.com',
      businessName: 'Dhaka Craft House',
      businessType: 'ecommerce',
      subscriptionPlan: 'payg',
      creditsAllocated: 5000,
      allowedDomain: 'https://dhakacraft.example',
      productApiUrl: '/api/demo/external-products',
      customModelKeyAllowed: true,
      createdBy: 'sandbox_super',
    },
    now
  );
  shop1.linkedUid = 'sandbox_shop_1';
  shop1.lastLoginAt = now;

  const shop2 = buildMerchantAdminRecord(
    {
      email: 'padmamart@gmail.com',
      businessName: 'Padma Mart BD',
      businessType: 'ecommerce',
      subscriptionPlan: 'payg',
      creditsAllocated: 2000,
      allowedDomain: 'https://padmamart.example',
      createdBy: 'sandbox_super',
    },
    now
  );

  const shop2Snapshot = createEmptyTenantSnapshot(shop2.id, shop2);
  shop2Snapshot.products = [
    {
      id: 'padma_prod_1',
      ownerId: shop2.id,
      sku: 'PM-TEA-500',
      name: 'Srimangal Organic Green Tea 500g',
      category: 'Groceries',
      price: 520,
      stock: 40,
      lowStockThreshold: 8,
      sizes: '500g',
      color: 'Natural',
      imageUrl: '',
      description: 'Single-estate organic green tea from Srimangal.',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    admins: [shop1, shop2],
    tenants: {
      sandbox_super: createDemoRichSnapshot('sandbox_super'),
      [shop1.id]: createDemoRichSnapshot(shop1.id),
      [shop2.id]: shop2Snapshot,
    },
  };
}

function loadSandboxStore(): SandboxStore {
  try {
    const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) return createInitialSandboxStore();
    const parsed = JSON.parse(raw) as SandboxStore;
    if (!parsed || !Array.isArray(parsed.admins) || !parsed.tenants) {
      return createInitialSandboxStore();
    }
    for (const key of Object.keys(parsed.tenants)) {
      const t = parsed.tenants[key];
      if (!Array.isArray(t.notifications)) t.notifications = [];
      if (!Array.isArray(t.quickReplies)) t.quickReplies = [];
      if (!Array.isArray(t.auditLogs)) t.auditLogs = [];
      if (!Array.isArray(t.channelEvents)) t.channelEvents = [];
      if (!Array.isArray(t.billingRequests)) t.billingRequests = [];
      if (!Array.isArray(t.commentTriggers)) t.commentTriggers = createSeedCommentTriggers(key);
    }
    return parsed;
  } catch {
    return createInitialSandboxStore();
  }
}

export function useWorkspaceData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessState, setAccessState] = useState<AccessState>('loading');
  const [role, setRole] = useState<UserRole>('admin');
  const [isSandbox, setIsSandbox] = useState(false);
  const [sandboxTenantId, setSandboxTenantId] = useState<string>('sandbox_super');
  const [activeAdminRecord, setActiveAdminRecord] = useState<MerchantAdmin | null>(null);
  const [inspectedAdmin, setInspectedAdmin] = useState<MerchantAdmin | null>(null);
  const [merchantAdmins, setMerchantAdmins] = useState<MerchantAdmin[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [sandboxStore, setSandboxStore] = useState<SandboxStore>(() => loadSandboxStore());
  const [state, setState] = useState<WorkspaceSnapshot>(() => createDemoRichSnapshot('sandbox_super'));
  const [platformInvoices, setPlatformInvoices] = useState<PlatformInvoice[]>([]);
  const [platformBroadcasts, setPlatformBroadcasts] = useState<PlatformBroadcast[]>([]);
  const [fraudBlacklist, setFraudBlacklist] = useState<FraudBlacklistEntry[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [gatewayUsage, setGatewayUsage] = useState<TenantGatewayUsage[]>([]);

  const conversationsRef = useRef<Conversation[]>(state.conversations);
  const processedWebhookIdsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    conversationsRef.current = state.conversations;
  }, [state.conversations]);

  useEffect(() => {
    const evts = state.channelEvents || [];
    for (const e of evts) {
      if (e.id) processedWebhookIdsRef.current.add(e.id);
    }
  }, [state.channelEvents]);

  // Never write to Firestore when in sandbox OR when Super Admin is inspecting a merchant panel
  const skipCloudWrites = isSandbox || inspectedAdmin !== null;

  // Persist local sandbox store ONLY when in sandbox mode
  useEffect(() => {
    if (isSandbox) {
      try {
        localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(sandboxStore));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [isSandbox, sandboxStore]);

  // Keep `state` synced with the active sandbox tenant whenever sandbox state changes
  const updateCurrentTenantState = useCallback(
    (updater: (prev: WorkspaceSnapshot) => WorkspaceSnapshot) => {
      setState((prev) => {
        const next = updater(prev);
        if (isSandbox) {
          setSandboxStore((store) => ({
            ...store,
            tenants: { ...store.tenants, [sandboxTenantId]: next },
          }));
        }
        return next;
      });
    },
    [isSandbox, sandboxTenantId]
  );

  // Startup Firestore connectivity check
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const refreshPlatformServices = useCallback(
    async (opts?: { isSuper?: boolean; uid?: string; email?: string; sandboxMode?: boolean }) => {
      try {
        const resp = await apiFetch('/api/platform/state');
        if (resp.ok) {
          const data = (await resp.json()) as {
            invoices?: PlatformInvoice[];
            broadcasts?: PlatformBroadcast[];
            blacklist?: FraudBlacklistEntry[];
            tickets?: SupportTicket[];
            gatewayUsage?: TenantGatewayUsage[];
          };
          if (Array.isArray(data.invoices)) setPlatformInvoices(data.invoices);
          if (Array.isArray(data.broadcasts)) setPlatformBroadcasts(data.broadcasts);
          if (Array.isArray(data.blacklist)) setFraudBlacklist(data.blacklist);
          if (Array.isArray(data.tickets)) setSupportTickets(data.tickets);
          if (Array.isArray(data.gatewayUsage)) setGatewayUsage(data.gatewayUsage);
        }
      } catch {
        // Non-fatal API fallback
      }

      const useCloud = opts?.sandboxMode === false && !isSandbox && Boolean(opts?.uid);
      if (useCloud && opts?.uid) {
        try {
          const isSuper = Boolean(opts.isSuper);
          const cleanEmail = normalizeAdminEmail(opts.email || '');
          const invQuery = isSuper
            ? query(collection(db, 'platform_invoices'), limit(100))
            : query(
                collection(db, 'platform_invoices'),
                where('adminId', '==', emailToAdminDocId(cleanEmail)),
                limit(50)
              );
          const tktQuery = isSuper
            ? query(collection(db, 'support_tickets'), limit(100))
            : query(collection(db, 'support_tickets'), where('ownerId', '==', opts.uid), limit(50));

          const [invSnap, bcSnap, blSnap, tktSnap] = await Promise.all([
            getDocs(invQuery).catch(() => null),
            getDocs(query(collection(db, 'platform_broadcasts'), limit(30))).catch(() => null),
            getDocs(query(collection(db, 'fraud_blacklist'), limit(150))).catch(() => null),
            getDocs(tktQuery).catch(() => null),
          ]);
          if (invSnap && invSnap.docs.length > 0) {
            setPlatformInvoices(
              invSnap.docs
                .map((d) => ({ ...(d.data() as PlatformInvoice), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            );
          }
          if (bcSnap && bcSnap.docs.length > 0) {
            setPlatformBroadcasts(
              bcSnap.docs
                .map((d) => ({ ...(d.data() as PlatformBroadcast), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            );
          }
          if (blSnap && blSnap.docs.length > 0) {
            setFraudBlacklist(
              blSnap.docs
                .map((d) => ({ ...(d.data() as FraudBlacklistEntry), phoneHash: d.id }))
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            );
          }
          if (tktSnap && tktSnap.docs.length > 0) {
            setSupportTickets(
              tktSnap.docs
                .map((d) => ({ ...(d.data() as SupportTicket), id: d.id }))
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            );
          }
        } catch {
          // Keep server API state if Firestore collections are still empty
        }
      }
    },
    [isSandbox]
  );

  const loadCloudMerchantAdmins = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'merchant_admins'), limit(100)));
      const list = snap.docs
        .map((d) => ({ ...(d.data() as MerchantAdmin), id: d.id }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setMerchantAdmins(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCloudError(msg);
      try {
        handleFirestoreError(err, OperationType.LIST, 'merchant_admins');
      } catch {
        // Structured log recorded
      }
    }
  }, []);

  const loadCloudWorkspace = useCallback(
    async (uid: string, seedMeta?: MerchantAdmin | null, isSuperAdminUser = false) => {
      setSyncing(true);
      setCloudError(null);
      let activePath = `users/${uid}`;
      let currentOp: OperationType = OperationType.GET;
      try {
        const wsRef = doc(db, 'users', uid);
        const wsSnap = await getDoc(wsRef);

        if (!wsSnap.exists()) {
          currentOp = OperationType.WRITE;
          const snapshot = isSuperAdminUser
            ? createDemoRichSnapshot(uid)
            : createEmptyTenantSnapshot(uid, seedMeta || undefined);

          // Step 1: Create root workspace document
          activePath = `users/${uid}`;
          await setDoc(wsRef, snapshot.workspace);

          // Step 2: Create primary subcollection documents (only if any exist)
          const batch1Count =
            snapshot.products.length +
            snapshot.customers.length +
            snapshot.conversations.length +
            snapshot.orders.length +
            snapshot.kb.length +
            snapshot.followups.length +
            snapshot.appointments.length +
            snapshot.notifications.length;
          if (batch1Count > 0) {
            activePath = `users/${uid}/subcollections`;
            const batch1 = writeBatch(db);
            for (const p of snapshot.products) batch1.set(doc(db, 'users', uid, 'products', p.id), stripId(p));
            for (const c of snapshot.customers) batch1.set(doc(db, 'users', uid, 'customers', c.id), stripId(c));
            for (const cv of snapshot.conversations) {
              batch1.set(doc(db, 'users', uid, 'conversations', cv.id), stripId(cv));
            }
            for (const o of snapshot.orders) batch1.set(doc(db, 'users', uid, 'orders', o.id), stripId(o));
            for (const k of snapshot.kb) batch1.set(doc(db, 'users', uid, 'kb', k.id), stripId(k));
            for (const f of snapshot.followups) batch1.set(doc(db, 'users', uid, 'followups', f.id), stripId(f));
            for (const a of snapshot.appointments) batch1.set(doc(db, 'users', uid, 'appointments', a.id), stripId(a));
            for (const n of snapshot.notifications) batch1.set(doc(db, 'users', uid, 'notifications', n.id), stripId(n));
            await batch1.commit();
          }

          // Step 3: Create conversation messages after parent conversations exist
          if (snapshot.conversations.length > 0) {
            activePath = `users/${uid}/conversations/messages`;
            const batch2 = writeBatch(db);
            let msgCount = 0;
            for (const cv of snapshot.conversations) {
              for (const m of snapshot.messages[cv.id] || []) {
                batch2.set(doc(db, 'users', uid, 'conversations', cv.id, 'messages', m.id), stripId(m));
                msgCount++;
              }
            }
            if (msgCount > 0) await batch2.commit();
          }

          setState(snapshot);
          return;
        }

        currentOp = OperationType.LIST;
        activePath = `users/${uid}/collections`;
        const ownerFilter = where('ownerId', '==', uid);
        const listRequired = async (sub: string) => {
          try {
            const maxDocs = sub === 'products' ? 2000 : 50;
            return await getDocs(query(collection(db, 'users', uid, sub), ownerFilter, limit(maxDocs)));
          } catch (err) {
            activePath = `users/${uid}/${sub}`;
            throw err;
          }
        };
        const [
          prodSnap,
          custSnap,
          convSnap,
          ordSnap,
          kbSnap,
          fuSnap,
          aptSnap,
          notifSnap,
          qrSnap,
          auditSnap,
          chEventSnap,
          billSnap,
          trigSnap,
        ] = await Promise.all([
          listRequired('products'),
          listRequired('customers'),
          listRequired('conversations'),
          listRequired('orders'),
          listRequired('kb'),
          listRequired('followups'),
          listRequired('appointments'),
          listRequired('notifications'),
          getDocs(query(collection(db, 'users', uid, 'quick_replies'), ownerFilter, limit(50))).catch(() => null),
          getDocs(query(collection(db, 'users', uid, 'audit_logs'), ownerFilter, limit(50))).catch(() => null),
          getDocs(query(collection(db, 'users', uid, 'channel_events'), ownerFilter, limit(30))).catch(() => null),
          getDocs(query(collection(db, 'users', uid, 'billing_requests'), ownerFilter, limit(30))).catch(() => null),
          getDocs(query(collection(db, 'users', uid, 'comment_triggers'), ownerFilter, limit(50))).catch(() => null),
        ]);

        const rawConvs = convSnap.docs.map((d) => ({ ...(d.data() as Conversation), id: d.id }));
        const msgEntries = await Promise.all(
          rawConvs.map(async (cv) => {
            const mSnap = await getDocs(
              query(collection(db, 'users', uid, 'conversations', cv.id, 'messages'), ownerFilter, limit(50))
            );
            const list = mSnap.docs
              .map((md) => ({ ...(md.data() as ChatMessage), id: md.id }))
              .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
            return [cv.id, list] as const;
          })
        );
        const rawMessages = Object.fromEntries(msgEntries);
        const mergedThreads = mergeDuplicateConversations(rawConvs, rawMessages);
        conversationsRef.current = mergedThreads.conversations;

        const rawOrders = ordSnap.docs
          .map((d) => ({ ...(d.data() as Order), id: d.id }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const dedupedOrders = deduplicateOrders(rawOrders);

        const rawNotifs = notifSnap.docs
          .map((d) => ({ ...(d.data() as AdminNotification), id: d.id }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const dedupedNotifs = deduplicateNotifications(rawNotifs);

        if (
          auth.currentUser?.uid === uid &&
          (mergedThreads.removedConvIds.length > 0 ||
            dedupedOrders.removedOrderIds.length > 0 ||
            dedupedNotifs.removedNotifIds.length > 0)
        ) {
          void (async () => {
            try {
              const batch = writeBatch(db);
              for (const primary of mergedThreads.primaryUpdates) {
                for (const m of mergedThreads.movedMessagesByConvId[primary.id] || []) {
                  batch.set(doc(db, 'users', uid, 'conversations', primary.id, 'messages', m.id), stripId(m));
                }
                batch.update(doc(db, 'users', uid, 'conversations', primary.id), {
                  status: primary.status,
                  intent: primary.intent,
                  handoffReason: primary.handoffReason || '',
                  lastMessage: primary.lastMessage,
                  unreadCount: primary.unreadCount,
                  updatedAt: primary.updatedAt,
                });
              }
              for (const dupId of mergedThreads.removedConvIds) {
                for (const dupMsg of rawMessages[dupId] || []) {
                  batch.delete(doc(db, 'users', uid, 'conversations', dupId, 'messages', dupMsg.id));
                }
                batch.delete(doc(db, 'users', uid, 'conversations', dupId));
              }
              for (const dupOrderId of dedupedOrders.removedOrderIds) {
                batch.delete(doc(db, 'users', uid, 'orders', dupOrderId));
              }
              for (const dupNotifId of dedupedNotifs.removedNotifIds) {
                batch.delete(doc(db, 'users', uid, 'notifications', dupNotifId));
              }
              await batch.commit();
            } catch {
              // Non-fatal cleanup if background batch hits transient offline state
            }
          })();
        }

        setState({
          workspace: wsSnap.data() as WorkspaceProfile,
          products: prodSnap.docs.map((d) => ({ ...(d.data() as Product), id: d.id })),
          customers: custSnap.docs.map((d) => ({ ...(d.data() as Customer), id: d.id })),
          conversations: mergedThreads.conversations,
          messages: mergedThreads.messages,
          orders: dedupedOrders.orders,
          kb: kbSnap.docs.map((d) => ({ ...(d.data() as KnowledgeEntry), id: d.id })),
          followups: fuSnap.docs.map((d) => ({ ...(d.data() as FollowUp), id: d.id })),
          appointments: aptSnap.docs.map((d) => ({ ...(d.data() as Appointment), id: d.id })),
          notifications: dedupedNotifs.notifications,
          quickReplies: qrSnap
            ? qrSnap.docs
                .map((d) => ({ ...(d.data() as QuickReplyItem), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            : [],
          auditLogs: auditSnap
            ? auditSnap.docs
                .map((d) => ({ ...(d.data() as AuditLogEntry), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            : [],
          channelEvents: chEventSnap
            ? chEventSnap.docs
                .map((d) => ({ ...(d.data() as ChannelWebhookEvent), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            : [],
          billingRequests: billSnap
            ? billSnap.docs
                .map((d) => ({ ...(d.data() as BillingTopUpRequest), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            : [],
          commentTriggers: trigSnap
            ? trigSnap.docs
                .map((d) => ({ ...(d.data() as CommentTrigger), id: d.id }))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            : [],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setCloudError(`${msg} [${currentOp}: ${activePath}]`);
        try {
          handleFirestoreError(err, currentOp, activePath);
        } catch {
          // Structured error logged
        }
      } finally {
        setSyncing(false);
      }
    },
    []
  );

  const evaluateFirebaseUserAccess = useCallback(
    async (nextUser: User) => {
      // Real Firebase login always leaves sandbox mode
      setIsSandbox(false);
      setCloudError(null);

      // Firestore rules strictly require token.email_verified == true.
      // Stop before querying super_admins or merchant_admins until verified.
      if (!nextUser.emailVerified) {
        setActiveAdminRecord(null);
        setMerchantAdmins([]);
        setAccessState('email_unverified');
        setSyncing(false);
        return;
      }

      setAuthNotice(null);
      setSyncing(true);
      setAccessState('loading');

      const email = normalizeAdminEmail(nextUser.email || '');
      const isBootstrappedSuper = email === BOOTSTRAPPED_SUPER_ADMIN_EMAIL;

      let isSuperDoc = false;
      if (!isBootstrappedSuper) {
        try {
          const saSnap = await getDoc(doc(db, 'super_admins', nextUser.uid));
          isSuperDoc = saSnap.exists();
        } catch {
          isSuperDoc = false;
        }
      }

      let adminRecord: MerchantAdmin | null = null;
      if (!isBootstrappedSuper && !isSuperDoc && email) {
        try {
          const adminDocId = emailToAdminDocId(email);
          const adSnap = await getDoc(doc(db, 'merchant_admins', adminDocId));
          if (adSnap.exists()) {
            adminRecord = { ...(adSnap.data() as MerchantAdmin), id: adSnap.id };
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setCloudError(`${msg} [get: merchant_admins/${emailToAdminDocId(email)}]`);
        }
      }

      const access = resolveUserAccess({
        email,
        isSuperAdminDoc: isSuperDoc,
        adminRecord,
      });

      if (access.role === 'super_admin') {
        setRole('super_admin');
        setActiveAdminRecord(null);
        setAccessState('authorized');
        await Promise.all([
          loadCloudMerchantAdmins(),
          refreshPlatformServices({ isSuper: true, uid: nextUser.uid, email, sandboxMode: false }),
        ]);
        setSyncing(false);
      } else if (access.role === 'admin' && adminRecord) {
        setState(createEmptyTenantSnapshot(nextUser.uid, adminRecord));
        setRole('admin');
        setActiveAdminRecord(adminRecord);
        setAccessState('authorized');
        // Link Firebase Auth UID + lastLoginAt on merchant_admins doc
        try {
          const now = new Date().toISOString();
          await updateDoc(doc(db, 'merchant_admins', adminRecord.id), {
            linkedUid: nextUser.uid,
            lastLoginAt: now,
            updatedAt: now,
          });
          setActiveAdminRecord({ ...adminRecord, linkedUid: nextUser.uid, lastLoginAt: now, updatedAt: now });
        } catch {
          // Non-fatal if already synced
        }
        await Promise.all([
          loadCloudWorkspace(nextUser.uid, adminRecord, false),
          refreshPlatformServices({ isSuper: false, uid: nextUser.uid, email, sandboxMode: false }),
        ]);
      } else if (access.role === 'suspended') {
        setActiveAdminRecord(adminRecord);
        setMerchantAdmins([]);
        setAccessState('suspended');
        setSyncing(false);
      } else {
        setActiveAdminRecord(null);
        setMerchantAdmins([]);
        setAccessState('unauthorized');
        setSyncing(false);
      }
    },
    [loadCloudMerchantAdmins, loadCloudWorkspace, refreshPlatformServices]
  );

  // Firebase Auth listener + RBAC Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        if (!isSandbox) {
          setAccessState('signed_out');
          setActiveAdminRecord(null);
          setMerchantAdmins([]);
        }
        return;
      }

      await evaluateFirebaseUserAccess(nextUser);
    });
    return unsub;
  }, [evaluateFirebaseUserAccess, isSandbox]);

  // Sandbox entry helpers (strictly localStorage preview, never touches Firestore)
  const enterSandboxSuperAdmin = useCallback(() => {
    const store = loadSandboxStore();
    setSandboxStore(store);
    setIsSandbox(true);
    setRole('super_admin');
    setSandboxTenantId('sandbox_super');
    setActiveAdminRecord(null);
    setMerchantAdmins(store.admins);
    setState(store.tenants.sandbox_super || createDemoRichSnapshot('sandbox_super'));
    setAccessState('authorized');
    setCloudError(null);
    void refreshPlatformServices({ sandboxMode: true });
  }, [refreshPlatformServices]);

  const enterSandboxMerchant = useCallback((adminId?: string) => {
    const store = loadSandboxStore();
    const target = (adminId && store.admins.find((a) => a.id === adminId)) || store.admins[0];
    if (!target) {
      setActiveAdminRecord(null);
      setIsSandbox(true);
      setAccessState('unauthorized');
      return;
    }
    const existingTenant = store.tenants[target.id] || createEmptyTenantSnapshot(target.id, target);
    setSandboxStore({
      ...store,
      tenants: { ...store.tenants, [target.id]: existingTenant },
    });
    setIsSandbox(true);
    setRole('admin');
    setInspectedAdmin(null);
    setSandboxTenantId(target.id);
    setActiveAdminRecord(target);
    setState(existingTenant);
    setAccessState('authorized');
    setCloudError(null);
    void refreshPlatformServices({ sandboxMode: true });
  }, [refreshPlatformServices]);

  const exitSandbox = useCallback(() => {
    setIsSandbox(false);
    setInspectedAdmin(null);
    setActiveAdminRecord(null);
    setAccessState(user ? 'authorized' : 'signed_out');
  }, [user]);

  const signOut = useCallback(async () => {
    setIsSandbox(false);
    setInspectedAdmin(null);
    setActiveAdminRecord(null);
    setMerchantAdmins([]);
    setCloudError(null);
    setAuthNotice(null);
    if (user) {
      await signOutUser();
    } else {
      setAccessState('signed_out');
    }
  }, [user]);

  // Super Admin CRUD: Create E-Commerce Admin
  const createMerchantAdmin = useCallback(
    async (input: Omit<CreateMerchantAdminInput, 'createdBy'>): Promise<{ ok: boolean; error?: string; admin?: MerchantAdmin }> => {
      if (!isValidAdminEmail(input.email)) {
        return { ok: false, error: 'Please enter a valid Google email address.' };
      }
      if (!input.businessName.trim()) {
        return { ok: false, error: 'Shop / business name is required.' };
      }
      const createdBy = user?.uid || 'sandbox_super';
      const record = buildMerchantAdminRecord({ ...input, createdBy });

      const currentList = isSandbox ? sandboxStore.admins : merchantAdmins;
      if (currentList.some((a) => a.id === record.id || a.email === record.email)) {
        return { ok: false, error: 'An admin account with this Google email already exists.' };
      }

      if (isSandbox) {
        const nextAdmins = [record, ...sandboxStore.admins];
        const nextTenant = createEmptyTenantSnapshot(record.id, record);
        setSandboxStore((prev) => ({
          admins: nextAdmins,
          tenants: { ...prev.tenants, [record.id]: nextTenant },
        }));
        setMerchantAdmins(nextAdmins);
        return { ok: true, admin: record };
      }

      if (!user || role !== 'super_admin') {
        return { ok: false, error: 'Only Super Admin can create merchant admins.' };
      }

      try {
        await setDoc(doc(db, 'merchant_admins', record.id), record);
        setMerchantAdmins((prev) => [record, ...prev]);
        return { ok: true, admin: record };
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Failed to create admin.';
        try {
          handleFirestoreError(err, OperationType.WRITE, `merchant_admins/${record.id}`);
        } catch {
          // Structured error logged already
        }
        return { ok: false, error: errorMessage };
      }
    },
    [isSandbox, merchantAdmins, role, sandboxStore.admins, user]
  );

  const updateMerchantAdmin = useCallback(
    async (adminId: string, patch: Partial<Pick<MerchantAdmin, 'businessName' | 'businessType' | 'subscriptionPlan' | 'creditsAllocated' | 'status' | 'allowedDomain' | 'productApiUrl'>>) => {
      const updatedAt = new Date().toISOString();
      if (isSandbox) {
        setSandboxStore((prev) => {
          const nextAdmins = prev.admins.map((a) => (a.id === adminId ? { ...a, ...patch, updatedAt } : a));
          setMerchantAdmins(nextAdmins);
          return { ...prev, admins: nextAdmins };
        });
        return;
      }
      if (!user || role !== 'super_admin') return;
      try {
        await updateDoc(doc(db, 'merchant_admins', adminId), { ...patch, updatedAt });
        setMerchantAdmins((prev) => prev.map((a) => (a.id === adminId ? { ...a, ...patch, updatedAt } : a)));
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `merchant_admins/${adminId}`);
      }
    },
    [isSandbox, role, user]
  );

  const deleteMerchantAdmin = useCallback(
    async (adminId: string) => {
      if (isSandbox) {
        setSandboxStore((prev) => {
          const nextAdmins = prev.admins.filter((a) => a.id !== adminId);
          setMerchantAdmins(nextAdmins);
          const nextTenants = { ...prev.tenants };
          delete nextTenants[adminId];
          return { admins: nextAdmins, tenants: nextTenants };
        });
        return;
      }
      if (!user || role !== 'super_admin') return;
      try {
        await deleteDoc(doc(db, 'merchant_admins', adminId));
        setMerchantAdmins((prev) => prev.filter((a) => a.id !== adminId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `merchant_admins/${adminId}`);
      }
    },
    [isSandbox, role, user]
  );

  // Load sample products/orders into an empty merchant shop (explicit user action)
  const loadSampleDataForWorkspace = useCallback(async () => {
    const uid = isSandbox ? sandboxTenantId : user?.uid;
    if (!uid) return;
    const sample = createDemoRichSnapshot(uid);
    const merged: WorkspaceSnapshot = {
      ...sample,
      workspace: {
        ...sample.workspace,
        businessName: state.workspace.businessName,
        subscriptionPlan: state.workspace.subscriptionPlan,
        creditsRemaining: state.workspace.creditsRemaining,
        allowedDomain: state.workspace.allowedDomain,
        productApiUrl: state.workspace.productApiUrl,
      },
    };
    updateCurrentTenantState(() => merged);
    if (!skipCloudWrites && user) {
      try {
        await setDoc(doc(db, 'users', user.uid), merged.workspace);
        const batch1 = writeBatch(db);
        for (const p of merged.products) batch1.set(doc(db, 'users', user.uid, 'products', p.id), stripId(p));
        for (const c of merged.customers) batch1.set(doc(db, 'users', user.uid, 'customers', c.id), stripId(c));
        for (const cv of merged.conversations) {
          batch1.set(doc(db, 'users', user.uid, 'conversations', cv.id), stripId(cv));
        }
        for (const o of merged.orders) batch1.set(doc(db, 'users', user.uid, 'orders', o.id), stripId(o));
        for (const k of merged.kb) batch1.set(doc(db, 'users', user.uid, 'kb', k.id), stripId(k));
        for (const f of merged.followups) batch1.set(doc(db, 'users', user.uid, 'followups', f.id), stripId(f));
        for (const a of merged.appointments) batch1.set(doc(db, 'users', user.uid, 'appointments', a.id), stripId(a));
        await batch1.commit();

        const batch2 = writeBatch(db);
        let msgCount = 0;
        for (const cv of merged.conversations) {
          for (const m of merged.messages[cv.id] || []) {
            batch2.set(doc(db, 'users', user.uid, 'conversations', cv.id, 'messages', m.id), stripId(m));
            msgCount++;
          }
        }
        if (msgCount > 0) await batch2.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    }
  }, [isSandbox, sandboxTenantId, skipCloudWrites, state.workspace, updateCurrentTenantState, user]);

  const ownerId = isSandbox ? sandboxTenantId : inspectedAdmin?.linkedUid || inspectedAdmin?.id || user?.uid || 'demo';

  // Immutable operational audit logger (#10)
  const logAudit = useCallback(
    async (entry: {
      action: string;
      targetType: AuditLogEntry['targetType'];
      targetId?: string;
      summary: string;
    }) => {
      const now = new Date().toISOString();
      const actorEmail =
        inspectedAdmin?.email ||
        activeAdminRecord?.email ||
        user?.email ||
        (isSandbox ? 'sandbox@aipraktor.demo' : 'admin@aipraktor');
      const record: AuditLogEntry = {
        id: sanitizeId('audit'),
        ownerId,
        actorEmail,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId || '',
        summary: entry.summary.slice(0, 300),
        createdAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        auditLogs: [record, ...(prev.auditLogs || [])].slice(0, 100),
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'audit_logs', record.id), stripId(record));
        } catch {
          // Audit log failure stays non-blocking
        }
      }
      return record;
    },
    [activeAdminRecord?.email, inspectedAdmin?.email, isSandbox, ownerId, skipCloudWrites, updateCurrentTenantState, user]
  );

  // Workspace profile update
  const updateWorkspace = useCallback(
    async (patch: Partial<WorkspaceProfile>) => {
      const updatedAt = new Date().toISOString();
      if (!skipCloudWrites && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid), { ...patch, updatedAt });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
      }
      updateCurrentTenantState((prev) => ({
        ...prev,
        workspace: { ...prev.workspace, ...patch, updatedAt },
      }));
      const trackedKeys = Object.keys(patch).filter((k) =>
        [
          'voiceGreetingBn',
          'voiceDetailsBn',
          'voicePromptBn',
          'smsConfirmedTemplate',
          'smsCourierTemplate',
          'fraudNetworkOptIn',
          'fraudThreshold',
          'autoCallEnabled',
          'adminReviewEnabled',
        ].includes(k)
      );
      if (trackedKeys.length > 0) {
        void logAudit({
          action: 'workspace_settings_updated',
          targetType: 'settings',
          targetId: ownerId,
          summary: `Updated workspace configuration: ${trackedKeys.join(', ')}`,
        });
      }
    },
    [logAudit, ownerId, skipCloudWrites, updateCurrentTenantState, user]
  );

  // Add/update message & conversation
  const appendMessage = useCallback(
    async (
      convId: string,
      msgData: Omit<ChatMessage, 'id' | 'ownerId' | 'createdAt'>,
      convPatch?: Partial<Conversation>
    ) => {
      const now = new Date().toISOString();
      const message: ChatMessage = { ...msgData, id: sanitizeId('msg'), ownerId, createdAt: now };
      conversationsRef.current = conversationsRef.current
        .map((c) =>
          c.id === convId
            ? { ...c, ...convPatch, lastMessage: (msgData.transcript || msgData.text).slice(0, 480), updatedAt: now }
            : c
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      updateCurrentTenantState((prev) => ({
        ...prev,
        messages: { ...prev.messages, [convId]: [...(prev.messages[convId] || []), message] },
        conversations: prev.conversations
          .map((c) =>
            c.id === convId
              ? { ...c, ...convPatch, lastMessage: (msgData.transcript || msgData.text).slice(0, 480), updatedAt: now }
              : c
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'conversations', convId, 'messages', message.id), stripId(message));
          await updateDoc(doc(db, 'users', user.uid, 'conversations', convId), {
            ...convPatch,
            lastMessage: (msgData.transcript || msgData.text).slice(0, 480),
            updatedAt: now,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/conversations/${convId}`);
        }
      }
      return message;
    },
    [ownerId, skipCloudWrites, updateCurrentTenantState, user]
  );

  const updateConversation = useCallback(
    async (convId: string, patch: Partial<Conversation>) => {
      const updatedAt = new Date().toISOString();
      updateCurrentTenantState((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) => (c.id === convId ? { ...c, ...patch, updatedAt } : c)),
      }));
      if (!skipCloudWrites && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'conversations', convId), { ...patch, updatedAt });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/conversations/${convId}`);
        }
      }
    },
    [skipCloudWrites, updateCurrentTenantState, user]
  );

  const createConversation = useCallback(
    async (input: { customerName: string; channel: Conversation['channel']; initialMessage: string }) => {
      const normalizedName = input.customerName.trim() || 'Meta Customer';
      const existingConv = findMatchingConversation(conversationsRef.current, input.channel, normalizedName);
      if (existingConv) {
        await appendMessage(
          existingConv.id,
          { sender: 'customer', type: 'text', text: input.initialMessage },
          { unreadCount: 1, status: existingConv.status === 'resolved' ? 'ai_active' : existingConv.status }
        );
        return existingConv;
      }

      const now = new Date().toISOString();
      const customerId = sanitizeId('cust');
      const convId = sanitizeId('conv');
      const msgId = sanitizeId('msg');
      const customer: Customer = {
        id: customerId,
        ownerId,
        name: normalizedName,
        phone: '',
        address: '',
        channel: input.channel,
        totalOrders: 0,
        totalSpent: 0,
        tags: 'New Lead',
        notes: '',
        aiSummary: '',
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      };
      const conv: Conversation = {
        id: convId,
        ownerId,
        customerId,
        customerName: normalizedName,
        channel: input.channel,
        status: 'ai_active',
        intent: 'greeting',
        lastMessage: input.initialMessage.slice(0, 480),
        unreadCount: 1,
        handoffReason: '',
        createdAt: now,
        updatedAt: now,
      };
      const msg: ChatMessage = {
        id: msgId,
        ownerId,
        sender: 'customer',
        type: 'text',
        text: input.initialMessage,
        createdAt: now,
      };
      conversationsRef.current = [conv, ...conversationsRef.current];
      updateCurrentTenantState((prev) => ({
        ...prev,
        customers: [customer, ...prev.customers],
        conversations: [conv, ...prev.conversations],
        messages: { ...prev.messages, [convId]: [msg] },
      }));
      if (!skipCloudWrites && user) {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', user.uid, 'customers', customerId), stripId(customer));
          batch.set(doc(db, 'users', user.uid, 'conversations', convId), stripId(conv));
          batch.set(doc(db, 'users', user.uid, 'conversations', convId, 'messages', msgId), stripId(msg));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/conversations/${convId}`);
        }
      }
      return conv;
    },
    [appendMessage, ownerId, skipCloudWrites, updateCurrentTenantState, user]
  );

  // Inventory CRUD
  const saveProduct = useCallback(
    async (prod: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const now = new Date().toISOString();
      const clamped = clampProductFieldsForStorage(prod);
      const preferredId = sanitizeProductId(prod.id);
      const skuKey = normalizeSkuKey(clamped.sku);
      const existingById = preferredId ? state.products.find((p) => p.id === preferredId) : undefined;
      const existing = existingById || (skuKey ? state.products.find((p) => normalizeSkuKey(p.sku) === skuKey) : undefined);
      const record: Product = {
        ...clamped,
        id: existing?.id || preferredId || sanitizeId('prod'),
        ownerId,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        products: existing ? prev.products.map((p) => (p.id === record.id ? record : p)) : [record, ...prev.products],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'products', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/products/${record.id}`);
        }
      }
      void logAudit({
        action: existing ? 'product_updated' : 'product_created',
        targetType: 'product',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} SKU ${record.sku} (${record.name}, stock: ${record.stock})`,
      });
      return record;
    },
    [logAudit, ownerId, skipCloudWrites, state.products, updateCurrentTenantState, user]
  );

  const saveProductsBatch = useCallback(
    async (prods: Array<Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }>) => {
      const now = new Date().toISOString();
      const plan = planProductBatchUpsert(prods, state.products, ownerId, now);
      updateCurrentTenantState((prev) => ({
        ...prev,
        products: plan.nextProducts,
      }));
      if (!skipCloudWrites && user) {
        try {
          const ops: Array<{ type: 'set' | 'delete'; record?: Product; id: string }> = [
            ...plan.duplicateIdsToDelete.map((id) => ({ type: 'delete' as const, id })),
            ...plan.recordsToSave.map((record) => ({ type: 'set' as const, id: record.id, record })),
          ];
          for (let i = 0; i < ops.length; i += 400) {
            const batch = writeBatch(db);
            for (const op of ops.slice(i, i + 400)) {
              const ref = doc(db, 'users', user.uid, 'products', op.id);
              if (op.type === 'delete') batch.delete(ref);
              else if (op.record) batch.set(ref, stripId(op.record));
            }
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/products`);
        }
      }
      void logAudit({
        action: 'product_batch_synced',
        targetType: 'product',
        targetId: 'batch',
        summary: `Batch synced ${plan.recordsToSave.length} items (+${plan.addedCount} new, ${plan.updatedCount} updated, -${plan.duplicateIdsToDelete.length} duplicates cleaned)`,
      });
      return {
        addedCount: plan.addedCount,
        updatedCount: plan.updatedCount,
        removedDuplicatesCount: plan.duplicateIdsToDelete.length,
        nextProducts: plan.nextProducts,
      };
    },
    [logAudit, ownerId, skipCloudWrites, state.products, updateCurrentTenantState, user]
  );

  const deduplicateProducts = useCallback(async () => {
    const plan = planProductDeduplication(state.products);
    if (plan.duplicateCount === 0) {
      return { removedCount: 0, keptCount: plan.uniqueProducts.length };
    }
    updateCurrentTenantState((prev) => ({
      ...prev,
      products: plan.uniqueProducts,
    }));
    if (!skipCloudWrites && user) {
      try {
        for (let i = 0; i < plan.duplicateIdsToDelete.length; i += 400) {
          const batch = writeBatch(db);
          for (const id of plan.duplicateIdsToDelete.slice(i, i + 400)) {
            batch.delete(doc(db, 'users', user.uid, 'products', id));
          }
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/products`);
      }
    }
    void logAudit({
      action: 'product_deduplicated',
      targetType: 'product',
      targetId: 'cleanup',
      summary: `Removed ${plan.duplicateCount} duplicate SKU rows; kept ${plan.uniqueProducts.length} unique products`,
    });
    return { removedCount: plan.duplicateCount, keptCount: plan.uniqueProducts.length };
  }, [logAudit, skipCloudWrites, state.products, updateCurrentTenantState, user]);

  const deleteProduct = useCallback(
    async (productId: string) => {
      const target = state.products.find((p) => p.id === productId);
      updateCurrentTenantState((prev) => ({ ...prev, products: prev.products.filter((p) => p.id !== productId) }));
      if (!skipCloudWrites && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'products', productId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/products/${productId}`);
        }
      }
      void logAudit({
        action: 'product_deleted',
        targetType: 'product',
        targetId: productId,
        summary: `Deleted product ${target ? `${target.sku} (${target.name})` : productId}`,
      });
    },
    [logAudit, skipCloudWrites, state.products, updateCurrentTenantState, user]
  );

  const deleteConversation = useCallback(
    async (convId: string) => {
      updateCurrentTenantState((prev) => {
        const nextConvs = prev.conversations.filter((c) => c.id !== convId);
        const nextMsgs = { ...prev.messages };
        delete nextMsgs[convId];
        return { ...prev, conversations: nextConvs, messages: nextMsgs };
      });
      if (!skipCloudWrites && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'conversations', convId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/conversations/${convId}`);
        }
      }
      void logAudit({
        action: 'conversation_deleted',
        targetType: 'order',
        targetId: convId,
        summary: `Deleted conversation thread ${convId}`,
      });
    },
    [logAudit, skipCloudWrites, updateCurrentTenantState, user]
  );

  // Orders & Stock Decrement / Auto-Calling Routing
  const createOrder = useCallback(
    async (ord: Omit<Order, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, reviewId?: string) => {
      const now = new Date().toISOString();
      const preserveTerminal =
        ord.status === 'booked' || ord.status === 'delivered' || ord.status === 'cancelled';
      const initialCallRouting = preserveTerminal
        ? { status: ord.status, callStatus: ord.callStatus || ('not_required' as const) }
        : ord.status === 'pending' && !state.workspace.autoCallEnabled
          ? { status: 'pending' as const, callStatus: 'not_required' as const }
          : resolveInitialOrderState(Boolean(state.workspace.autoCallEnabled));

      const record: Order = {
        ...ord,
        status: initialCallRouting.status,
        callStatus: ord.callStatus || initialCallRouting.callStatus,
        callAttempts: ord.callAttempts ?? 0,
        id: reviewId?.startsWith('hold_evt_') ? 'ord_' + reviewId.slice(5) : sanitizeId('ord'),
        ownerId,
        createdAt: now,
        updatedAt: now,
      };
      const matchedProduct = ord.productId ? state.products.find((p) => p.id === ord.productId) : undefined;
      let nextStock = matchedProduct ? decrementStockSafe(matchedProduct.stock, ord.quantity) : undefined;
      if (state.orders.some(o => o.orderNumber === record.orderNumber)) {
        record.orderNumber = 'AP-' + Date.now().toString(36).toUpperCase();
      }
      // Commit approval, reservation and order together, including when two tabs approve at once.
      if (!skipCloudWrites && user) {
        nextStock = await runTransaction(db, async tx => {
          const ref = (collection: string, id: string) => doc(db, 'users', user.uid, collection, id);
          const alert = reviewId ? await tx.get(ref('notifications', reviewId)) : undefined;
          if (reviewId && (!alert?.exists() || !['unread', 'read'].includes(alert.data().status))) {
            throw new Error('This review has already been handled.');
          }
          let stock: number | undefined;
          if (matchedProduct) {
            const product = await tx.get(ref('products', matchedProduct.id));
            if (!product.exists() || product.data().stock < ord.quantity || product.data().price !== matchedProduct.price ||
                product.data().name !== matchedProduct.name || product.data().sizes !== matchedProduct.sizes) {
              throw new Error('Product or stock changed. Refresh before creating this order.');
            }
            stock = product.data().stock - ord.quantity;
            tx.update(product.ref, { stock, updatedAt: now });
          }
          if (alert) tx.update(alert.ref, { status: 'approved', updatedAt: now });
          tx.set(ref('orders', record.id), stripId(record));
          return stock;
        });
      }

      updateCurrentTenantState((prev) => ({
        ...prev,
        orders: [record, ...prev.orders],
        notifications: reviewId ? prev.notifications.map(n => n.id === reviewId
          ? { ...n, status: 'approved' as const, updatedAt: now } : n) : prev.notifications,
        products:
          matchedProduct && nextStock !== undefined
            ? prev.products.map((p) => (p.id === matchedProduct.id ? { ...p, stock: nextStock, updatedAt: now } : p))
            : prev.products,
        customers: prev.customers.map((c) =>
          c.id === ord.customerId || (ord.phone && c.phone === ord.phone)
            ? { ...c, totalOrders: c.totalOrders + 1, totalSpent: c.totalSpent + ord.totalAmount, updatedAt: now }
            : c
        ),
      }));

      void logAudit({
        action: record.status === 'pending' ? 'order_pending_call' : 'order_created',
        targetType: 'order',
        targetId: record.id,
        summary: `Order ${record.orderNumber} (${record.status.toUpperCase()}) for ${record.customerName} (${record.phone}) — ৳${record.totalAmount}`,
      });
      return record;
    },
    [logAudit, ownerId, skipCloudWrites, state.products, state.orders, state.workspace.autoCallEnabled, updateCurrentTenantState, user]
  );

  const closeConfirmation = useCallback((orderId: string) => {
    if (skipCloudWrites || !user || !orderId.startsWith('ord_evt_')) return;
    void apiFetch('/api/integrations/confirmations/close', {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderId}),
    }).catch(()=>{ /* The Firestore pending check still protects the order. */ });
  }, [skipCloudWrites,user]);

  const deleteOrder = useCallback(async (orderId: string) => {
    const order = state.orders.find(o => o.id === orderId);
    if (!order) return;
    const updatedAt = new Date().toISOString();
    const restore = restockOnDelete(order);
    let stock: number | undefined;
    if (!skipCloudWrites && user) {
      stock = await runTransaction(db, async tx => {
        const ref = (collection: string, id: string) => doc(db, 'users', user.uid, collection, id);
        const saved = await tx.get(ref('orders', orderId));
        if (!saved.exists() || saved.data().updatedAt !== order.updatedAt) throw new Error('Order changed. Refresh and try again.');
        const product = restore ? await tx.get(ref('products', order.productId)) : undefined;
        const customer = order.customerId ? await tx.get(ref('customers', order.customerId)) : undefined;
        const next = product?.exists() ? Number(product.data().stock) + restore : undefined;
        if (product && next !== undefined) tx.update(product.ref, { stock: next, updatedAt });
        if (customer?.exists()) tx.update(customer.ref, { ...removeCustomerPurchase(customer.data() as Customer, order.totalAmount), updatedAt });
        tx.delete(saved.ref);
        return next;
      });
    }
    updateCurrentTenantState(prev => !prev.orders.some(o => o.id === orderId) ? prev : ({
      ...prev,
      orders: prev.orders.filter(o => o.id !== orderId),
      products: prev.products.map(p => restore && p.id === order.productId ? { ...p, stock: stock ?? p.stock + restore, updatedAt } : p),
      customers: prev.customers.map(c => c.id === order.customerId
        ? { ...c, ...removeCustomerPurchase(c, order.totalAmount), updatedAt } : c),
    }));
    closeConfirmation(orderId);
    void logAudit({ action: 'order_deleted', targetType: 'order', targetId: orderId, summary: 'Deleted order ' + order.orderNumber });
  }, [state.orders, skipCloudWrites, user, updateCurrentTenantState, logAudit, closeConfirmation]);

  const updateOrder = useCallback(
    async (orderId: string, patch: Partial<Order>, source?: 'manual') => {
      let updatedAt = new Date().toISOString();
      const target = state.orders.find((o) => o.id === orderId);
      const shouldRestock =
        Boolean(target) &&
        patch.status === 'cancelled' &&
        target?.status !== 'cancelled' &&
        Boolean(target?.productId);
      const matchedProduct = shouldRestock
        ? state.products.find((p) => p.id === target?.productId)
        : undefined;
      let restoredStock =
        matchedProduct && target ? matchedProduct.stock + Math.max(1, target.quantity || 1) : undefined;

      const manual = source === 'manual' &&
        (patch.status === 'confirmed' || patch.status === 'cancelled');
      if (manual && !skipCloudWrites && user) {
        if (!target) throw Error('Missing order');
        const saved = await saveCallResult(db,user.uid,{
          orderId,orderNumber:target.orderNumber,source:'manual',
          decision:patch.status === 'confirmed' ? 'confirmed' : 'cancelled',summary:'Manual review completed',
        });
        if (!saved) throw Error('Order already updated');
        restoredStock = saved.stock;
        updatedAt = saved.order.updatedAt;
      }
      updateCurrentTenantState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? { ...o, ...patch, updatedAt } : o)),
        products:
          matchedProduct && restoredStock !== undefined
            ? prev.products.map((p) => (p.id === matchedProduct.id ? { ...p, stock: restoredStock, updatedAt } : p))
            : prev.products,
      }));

      if (!manual && !skipCloudWrites && user) {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', user.uid, 'orders', orderId), { ...patch, updatedAt });
          if (matchedProduct && restoredStock !== undefined) {
            batch.update(doc(db, 'users', user.uid, 'products', matchedProduct.id), {
              stock: restoredStock,
              updatedAt,
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/orders/${orderId}`);
        }
      }

      if (target?.status === 'pending' && patch.status && patch.status !== 'pending') closeConfirmation(orderId);
      if (target && target.status === 'pending' && patch.status === 'confirmed') {
        void apiFetch('/api/whatsapp/order-alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey: state.workspace.widgetKey,
            orderNumber: target.orderNumber,
            customerName: target.customerName,
            phone: target.phone,
            totalAmount: target.totalAmount,
            itemsSummary: target.itemsSummary,
          }),
        }).catch(() => {});
      }

      void logAudit({
        action: patch.status === 'cancelled' ? 'order_cancelled' : 'order_updated',
        targetType: 'order',
        targetId: orderId,
        summary: `Updated ${target?.orderNumber || orderId}: ${Object.keys(patch).join(', ')}${restoredStock !== undefined ? ' (stock restored)' : ''}`,
      });
    },
    [logAudit, skipCloudWrites, state.orders, state.products, state.workspace.widgetKey, updateCurrentTenantState, user, closeConfirmation]
  );

  const startOrderCall = useCallback(
    async (order: Order, shopKey: string, eventId: string, signed: boolean, adminApproved = false, due = false) => {
      if (skipCloudWrites || !user || !signed) return;
      const messenger = order.sourceChannel === 'messenger';
      if (messenger && !due) {
        try {
          const response = await apiFetch('/api/integrations/confirmations/start', {
            method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({shopKey,eventId}),
          });
          if (!response.ok) throw Error('Could not start confirmation. Check the order and Firestore access.');
          const result = await response.json();
          if (result.duplicate) return;
          if (!result.immediate) {
            const summary = result.digital
              ? (result.delivered ? 'Messenger · waiting for customer' : 'Messenger · delivery failed, review required')
              : 'Manual review';
            await updateOrder(order.id, {callStatus:result.mobile ? 'pending_call' : 'not_required',
              callSummary:summary + (result.mobile ? ' · '+result.delayMinutes+' min' : '')});
            return;
          }
        } catch (error) {
          await updateOrder(order.id, {callStatus:'failed',callSummary:String(error).slice(0,350)});
          return;
        }
      }
      const request = automaticCallRequest(order, state.workspace, signed);
      if (skipCloudWrites || !user || !request) return;
      const lastCallAt = new Date().toISOString();
      if (!messenger) await updateOrder(order.id, { callStatus: 'calling', lastCallAt, callAttempts: 1 });
      try {
        const response = await apiFetch('/api/calls/initiate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...request, shopKey, eventId, adminApproved }),
        });
        if (messenger && [409,403].includes(response.status)) return;
        const call = await response.json();
        if (messenger && response.ok && call.mode === 'live') {
          await updateOrder(order.id, {callStatus:'calling', lastCallAt, callAttempts:1});
        }
        if (!response.ok || call.mode !== 'live') throw new Error(call.error || 'Live call unavailable');
      } catch (error) {
        await updateOrder(order.id, { callStatus: 'failed',
          callSummary: String(error).slice(0, 350) });
      }
    }, [skipCloudWrites, user, state.workspace, updateOrder]
  );

  const approveOrder = useCallback(async (notification: AdminNotification, input: Parameters<typeof createOrder>[0]) => {
    const order = await createOrder(input, notification.id);
    if (notification.id.startsWith('hold_evt_') && (notification.type === 'order_hold' || order.sourceChannel === 'messenger')) {
      await startOrderCall(order, state.workspace.widgetKey || '', notification.id.slice(5), true, true);
    }
  }, [createOrder, startOrderCall, state.workspace.widgetKey]);

  // Knowledge Base CRUD
  const saveKb = useCallback(
    async (entry: Omit<KnowledgeEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const now = new Date().toISOString();
      const existing = entry.id ? state.kb.find((k) => k.id === entry.id) : undefined;
      const record: KnowledgeEntry = {
        ...entry,
        id: existing?.id || sanitizeId('kb'),
        ownerId,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        kb: existing ? prev.kb.map((k) => (k.id === record.id ? record : k)) : [record, ...prev.kb],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'kb', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/kb/${record.id}`);
        }
      }
    },
    [ownerId, skipCloudWrites, state.kb, updateCurrentTenantState, user]
  );

  const deleteKb = useCallback(
    async (kbId: string) => {
      updateCurrentTenantState((prev) => ({ ...prev, kb: prev.kb.filter((k) => k.id !== kbId) }));
      if (!skipCloudWrites && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'kb', kbId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/kb/${kbId}`);
        }
      }
    },
    [skipCloudWrites, updateCurrentTenantState, user]
  );

  // Customer CRM
  const saveCustomer = useCallback(
    async (cust: Omit<Customer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const now = new Date().toISOString();
      const existing = cust.id ? state.customers.find((c) => c.id === cust.id) : undefined;
      const record: Customer = {
        ...cust,
        id: existing?.id || sanitizeId('cust'),
        ownerId,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        customers: existing ? prev.customers.map((c) => (c.id === record.id ? record : c)) : [record, ...prev.customers],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'customers', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/customers/${record.id}`);
        }
      }
    },
    [ownerId, skipCloudWrites, state.customers, updateCurrentTenantState, user]
  );

  // Follow-ups
  const saveFollowUp = useCallback(
    async (fu: Omit<FollowUp, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const now = new Date().toISOString();
      const existing = fu.id ? state.followups.find((f) => f.id === fu.id) : undefined;
      const record: FollowUp = {
        ...fu,
        id: existing?.id || sanitizeId('fu'),
        ownerId,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        followups: existing ? prev.followups.map((f) => (f.id === record.id ? record : f)) : [record, ...prev.followups],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'followups', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/followups/${record.id}`);
        }
      }
    },
    [ownerId, skipCloudWrites, state.followups, updateCurrentTenantState, user]
  );

  // Appointments
  const saveAppointment = useCallback(
    async (apt: Omit<Appointment, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const now = new Date().toISOString();
      const existing = apt.id ? state.appointments.find((a) => a.id === apt.id) : undefined;
      const record: Appointment = {
        ...apt,
        id: existing?.id || sanitizeId('apt'),
        ownerId,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        appointments: existing
          ? prev.appointments.map((a) => (a.id === record.id ? record : a))
          : [record, ...prev.appointments],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'appointments', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/appointments/${record.id}`);
        }
      }
      return record;
    },
    [ownerId, skipCloudWrites, state.appointments, updateCurrentTenantState, user]
  );

  // Admin Notifications (Fraud alerts & held orders)
  const createNotification = useCallback(
    async (input: Omit<AdminNotification, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      const record: AdminNotification = {
        ...input,
        id: sanitizeId('notif'),
        ownerId,
        createdAt: now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        notifications: [record, ...(prev.notifications || [])],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'notifications', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/notifications/${record.id}`);
        }
      }
      return record;
    },
    [ownerId, skipCloudWrites, updateCurrentTenantState, user]
  );

  const updateNotification = useCallback(
    async (notifId: string, patch: Pick<AdminNotification, 'status'>) => {
      const updatedAt = new Date().toISOString();
      const target = (state.notifications || []).find((n) => n.id === notifId);
      updateCurrentTenantState((prev) => ({
        ...prev,
        notifications: (prev.notifications || []).map((n) =>
          n.id === notifId ? { ...n, ...patch, updatedAt } : n
        ),
      }));
      if (!skipCloudWrites && user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'notifications', notifId), {
            ...patch,
            updatedAt,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/notifications/${notifId}`);
        }
      }
      if (patch.status === 'approved' || patch.status === 'rejected') {
        void logAudit({
          action: `notification_${patch.status}`,
          targetType: 'notification',
          targetId: notifId,
          summary: `${patch.status === 'approved' ? 'Approved' : 'Rejected'} held order alert (${target?.phone || notifId})`,
        });
      }
    },
    [logAudit, skipCloudWrites, state.notifications, updateCurrentTenantState, user]
  );

  // Cloud-synced Inbox Quick Replies (#4)
  const saveQuickReply = useCallback(
    async (input: { id?: string; label: string; text: string }) => {
      const now = new Date().toISOString();
      const existing = input.id ? (state.quickReplies || []).find((r) => r.id === input.id) : undefined;
      const record: QuickReplyItem = {
        id: existing?.id || sanitizeId('qr'),
        ownerId,
        label: input.label.trim().slice(0, 60),
        text: input.text.trim().slice(0, 1000),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        quickReplies: existing
          ? (prev.quickReplies || []).map((r) => (r.id === record.id ? record : r))
          : [record, ...(prev.quickReplies || [])],
      }));
      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'quick_replies', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/quick_replies/${record.id}`);
        }
      }
      void logAudit({
        action: existing ? 'quick_reply_updated' : 'quick_reply_created',
        targetType: 'settings',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Saved'} quick reply template "${record.label}"`,
      });
      return record;
    },
    [logAudit, ownerId, skipCloudWrites, state.quickReplies, updateCurrentTenantState, user]
  );

  const deleteQuickReply = useCallback(
    async (replyId: string) => {
      const target = (state.quickReplies || []).find((r) => r.id === replyId);
      updateCurrentTenantState((prev) => ({
        ...prev,
        quickReplies: (prev.quickReplies || []).filter((r) => r.id !== replyId),
      }));
      if (!skipCloudWrites && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'quick_replies', replyId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/quick_replies/${replyId}`);
        }
      }
      void logAudit({
        action: 'quick_reply_deleted',
        targetType: 'settings',
        targetId: replyId,
        summary: `Deleted quick reply template "${target?.label || replyId}"`,
      });
    },
    [logAudit, skipCloudWrites, state.quickReplies, updateCurrentTenantState, user]
  );

  // Billing & PAYG Credit Deposit / Top-Up (#8)
  const submitBillingTopUp = useCallback(
    async (input: {
      packageId: string;
      customAmountBdt?: number;
      paymentProvider: 'bkash' | 'nagad' | 'cash';
      trxId: string;
    }) => {
      const resp = await apiFetch('/api/billing/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageId: input.packageId,
          customAmountBdt: input.customAmountBdt,
          paymentProvider: input.paymentProvider,
          trxId: input.trxId,
          testMode:
            input.paymentProvider === 'nagad'
              ? state.workspace.nagadTestMode !== false
              : state.workspace.bkashTestMode !== false,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        creditsAdded?: number;
        amountBdt?: number;
        trxId?: string;
        provider?: BillingPaymentProvider;
        messageBn?: string;
        messageEn?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.messageBn || data.messageEn || data.error || 'Credit deposit failed.');
      }
      const now = new Date().toISOString();
      const added = Number(data.creditsAdded) || 0;
      const amountBdt = Number(data.amountBdt) || 0;
      const nextCredits = Math.max(0, (state.workspace.creditsRemaining || 0) + added);
      const currentPrepaid =
        typeof state.workspace.prepaidBalanceBdt === 'number'
          ? state.workspace.prepaidBalanceBdt
          : Math.round((state.workspace.creditsRemaining || 0) * 0.5);
      const nextPrepaidBalanceBdt = Math.max(0, Math.round(currentPrepaid + amountBdt));
      const reqDoc: BillingTopUpRequest = {
        id: sanitizeId('bill'),
        ownerId,
        packageId: input.packageId || `custom_${amountBdt}bdt`,
        credits: added,
        amountBdt,
        paymentProvider: data.provider || input.paymentProvider,
        trxId: data.trxId || input.trxId.trim().toUpperCase(),
        status: 'completed',
        createdAt: now,
        updatedAt: now,
      };
      updateCurrentTenantState((prev) => ({
        ...prev,
        workspace: {
          ...prev.workspace,
          creditsRemaining: nextCredits,
          prepaidBalanceBdt: nextPrepaidBalanceBdt,
          updatedAt: now,
        },
        billingRequests: [reqDoc, ...(prev.billingRequests || [])],
      }));
      if (!skipCloudWrites && user) {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', user.uid), {
            creditsRemaining: nextCredits,
            prepaidBalanceBdt: nextPrepaidBalanceBdt,
            updatedAt: now,
          });
          batch.set(doc(db, 'users', user.uid, 'billing_requests', reqDoc.id), stripId(reqDoc));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/billing_requests/${reqDoc.id}`);
        }
      }
      void logAudit({
        action: 'billing_topup',
        targetType: 'billing',
        targetId: reqDoc.id,
        summary: `Deposited +${added} PAYG credits (৳${reqDoc.amountBdt}) via ${reqDoc.paymentProvider.toUpperCase()} (${reqDoc.trxId})`,
      });
      return reqDoc;
    },
    [
      logAudit,
      ownerId,
      skipCloudWrites,
      state.workspace.bkashTestMode,
      state.workspace.creditsRemaining,
      state.workspace.nagadTestMode,
      state.workspace.prepaidBalanceBdt,
      updateCurrentTenantState,
      user,
    ]
  );

  // Sync queued webhook messages & orders from server into Firestore / local store (#1 & #3)
  const syncPendingWebhookEvents = useCallback(
    async (explicitKey?: string): Promise<number> => {
      const shopKey = explicitKey || state.workspace.widgetKey || '';
      if (!/^apk_[a-zA-Z0-9_]{6,64}$/.test(shopKey) || syncInFlightRef.current || inspectedAdmin) return 0;
      syncInFlightRef.current = true;
      const cloud = !skipCloudWrites && user ? db : null;
      try {
        const resp = await apiFetch(`/api/integrations/channels/events/${encodeURIComponent(shopKey)}`);
        if (!resp.ok) return 0;
        const { pendingSync = [], callResults = [], dueCalls = [] } = await resp.json() as {
          pendingSync: PendingWebhookSyncItem[]; callResults: CallResult[]; dueCalls: string[];
        };
        const ackIds: string[] = [];
        const completed: string[] = [];
        for (const result of callResults) {
          if (!cloud) break;
          const saved = await saveCallResult(cloud, ownerId, result);
          completed.push(result.orderId);
          if (!saved) continue;
          const { order, stock, notification } = saved;
          updateCurrentTenantState(prev => ({
            ...prev,
            notifications: notification ? [notification,...prev.notifications.filter(n=>n.id!==notification.id)] : prev.notifications,
            orders: prev.orders.map(o => o.id === order.id ? order : o),
            products: prev.products.map(p => p.id === order.productId && stock !== undefined ? { ...p, stock } : p),
          }));
          if (order.status === 'confirmed') {
            void apiFetch('/api/whatsapp/order-alert', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ widgetKey: shopKey, orderNumber: order.orderNumber, customerName: order.customerName,
                phone: order.phone, totalAmount: order.totalAmount, itemsSummary: order.itemsSummary }),
            }).catch(() => {});
          }
        }
        if (cloud) for (const id of dueCalls) {
          const pending = state.orders.find(o => o.id === id && o.status === 'pending' && o.sourceChannel === 'messenger');
          if (pending) await startOrderCall(pending,shopKey,id.slice(4),true,false,true);
        }
        for (const item of [...pendingSync].reverse()) {
          if (processedWebhookIdsRef.current.has(item.id)) {
            ackIds.push(item.id);
            continue;
          }
          const previous = item.threadId
            ? conversationsRef.current.find(c => c.id === 'conv_meta_' + item.threadId)
            : findMatchingConversation(conversationsRef.current, item.inboxChannel, item.senderName);
          const saved = await saveSocialTurn(cloud, ownerId, item, state.workspace, previous,
            state.products.find(p => p.id === item.extractedOrder?.productId));
          // A different tab may still be starting the call after committing this receipt.
          if (!saved && item.orderDecision === 'auto_create') {
            if (Date.now() - Date.parse(item.createdAt) < 60_000) continue;
            // Resume if a previous tab closed between writing the order and starting confirmation.
            // The server returns a duplicate receipt if another tab has already started it.
            const pending = state.orders.find(o=>o.id === 'ord_'+item.id && o.status === 'pending');
            if (cloud && pending?.sourceChannel === 'messenger' && !pending.callAttempts) {
              await startOrderCall(pending, shopKey, item.id, Boolean(item.signedMeta));
            }
          }
          processedWebhookIdsRef.current.add(item.id);
          ackIds.push(item.id);
          if (!saved) continue;
          const { conv, customer, messages, event, order, notification, stock } = saved;
          conversationsRef.current = [conv, ...conversationsRef.current.filter(c => c.id !== conv.id)];
          updateCurrentTenantState(prev => ({
            ...prev,
            conversations: [conv, ...prev.conversations.filter(c => c.id !== conv.id)],
            messages: { ...prev.messages, [conv.id]: [...(prev.messages[conv.id] || []), ...messages] },
            channelEvents: [event, ...prev.channelEvents].slice(0, 50),
            customers: customer ? [customer, ...prev.customers] : prev.customers.map(c =>
              order && c.id === order.customerId ? { ...c, phone: order.phone, address: order.address, totalOrders: c.totalOrders + 1, totalSpent: c.totalSpent + order.totalAmount } : c),
            orders: order ? [order, ...prev.orders] : prev.orders,
            products: prev.products.map(p => order?.productId === p.id && stock !== undefined ? { ...p, stock } : p),
            notifications: notification ? [notification, ...prev.notifications] : prev.notifications,
          }));
          if (!order) continue;
          void logAudit({ action: 'order_pending_call', targetType: 'order', targetId: order.id,
            summary: `Pending ${order.orderNumber} from ${item.channel}` });
          if (cloud) await startOrderCall(order, shopKey, item.id, Boolean(item.signedMeta));
        }
        if (ackIds.length || completed.length) {
          await apiFetch('/api/integrations/channels/ack-sync', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ shopKey, itemIds: ackIds, completed }),
          });
        }
        return ackIds.length;
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Unable to sync incoming orders.');
        return 0;
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [state.workspace, state.products, state.orders, inspectedAdmin, skipCloudWrites, user, ownerId, logAudit, startOrderCall, updateCurrentTenantState]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const updatedAt = new Date().toISOString();
    const unreadIds = (state.notifications || []).filter((n) => n.status === 'unread').map((n) => n.id);
    if (unreadIds.length === 0) return;
    updateCurrentTenantState((prev) => ({
      ...prev,
      notifications: (prev.notifications || []).map((n) =>
        n.status === 'unread' ? { ...n, status: 'read', updatedAt } : n
      ),
    }));
    if (!skipCloudWrites && user) {
      try {
        const batch = writeBatch(db);
        for (const id of unreadIds) {
          batch.update(doc(db, 'users', user.uid, 'notifications', id), { status: 'read', updatedAt });
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/notifications`);
      }
    }
  }, [skipCloudWrites, state.notifications, updateCurrentTenantState, user]);

  const deleteNotification = useCallback(
    async (notifId: string) => {
      updateCurrentTenantState((prev) => ({
        ...prev,
        notifications: (prev.notifications || []).filter((n) => n.id !== notifId),
      }));
      if (!skipCloudWrites && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'notifications', notifId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/notifications/${notifId}`);
        }
      }
    },
    [skipCloudWrites, updateCurrentTenantState, user]
  );

  const decrementCredit = useCallback(async () => {
    const updatedAt = new Date().toISOString();
    const creditsRemaining = Math.max(0, state.workspace.creditsRemaining - 1);
    const totalRepliesUsed = state.workspace.totalRepliesUsed + 1;
    updateCurrentTenantState((prev) => ({
      ...prev,
      workspace: { ...prev.workspace, creditsRemaining, totalRepliesUsed, updatedAt },
    }));
    if (!skipCloudWrites && user) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          creditsRemaining,
          totalRepliesUsed,
          updatedAt,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    }
  }, [skipCloudWrites, state.workspace.creditsRemaining, state.workspace.totalRepliesUsed, updateCurrentTenantState, user]);

  // --- #3 Comment-to-DM Triggers CRUD ---
  const saveCommentTrigger = useCallback(
    async (
      input: Omit<CommentTrigger, 'id' | 'ownerId' | 'hitCount' | 'createdAt' | 'updatedAt'> & {
        id?: string;
        hitCount?: number;
      }
    ) => {
      const now = new Date().toISOString();
      const existing = input.id ? (state.commentTriggers || []).find((t) => t.id === input.id) : undefined;
      const record: CommentTrigger = {
        id: existing?.id || sanitizeId('trig'),
        ownerId,
        postId: input.postId.trim() || '*',
        keywords: input.keywords.trim(),
        productId: input.productId,
        productName: input.productName,
        dmTemplate: input.dmTemplate.trim(),
        checkoutUrl: input.checkoutUrl.trim(),
        active: input.active,
        hitCount: input.hitCount ?? existing?.hitCount ?? 0,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const nextList = existing
        ? (state.commentTriggers || []).map((t) => (t.id === record.id ? record : t))
        : [record, ...(state.commentTriggers || [])];

      updateCurrentTenantState((prev) => ({
        ...prev,
        commentTriggers: nextList,
      }));
      void apiFetch('/api/triggers/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopKey: state.workspace.widgetKey || 'apk_dhakacraft_demo01',
          triggers: nextList,
        }),
      }).catch(() => {});

      if (!skipCloudWrites && user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'comment_triggers', record.id), stripId(record));
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/comment_triggers/${record.id}`);
        }
      }
      void logAudit({
        action: existing ? 'comment_trigger_updated' : 'comment_trigger_created',
        targetType: 'comment_trigger',
        targetId: record.id,
        summary: `Comment-to-DM rule for "${record.productName}" (Post: ${record.postId})`,
      });
      return record;
    },
    [logAudit, ownerId, skipCloudWrites, state.commentTriggers, state.workspace.widgetKey, updateCurrentTenantState, user]
  );

  const deleteCommentTrigger = useCallback(
    async (triggerId: string) => {
      const target = (state.commentTriggers || []).find((t) => t.id === triggerId);
      const nextList = (state.commentTriggers || []).filter((t) => t.id !== triggerId);
      updateCurrentTenantState((prev) => ({
        ...prev,
        commentTriggers: nextList,
      }));
      void apiFetch('/api/triggers/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopKey: state.workspace.widgetKey || 'apk_dhakacraft_demo01',
          triggers: nextList,
        }),
      }).catch(() => {});

      if (!skipCloudWrites && user) {
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'comment_triggers', triggerId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/comment_triggers/${triggerId}`);
        }
      }
      void logAudit({
        action: 'comment_trigger_deleted',
        targetType: 'comment_trigger',
        targetId: triggerId,
        summary: `Removed Comment-to-DM trigger (${target?.keywords || triggerId})`,
      });
    },
    [logAudit, skipCloudWrites, state.commentTriggers, state.workspace.widgetKey, updateCurrentTenantState, user]
  );

  // --- #4 Platform PAYG Billing & Overdue Auto-Suspend ---
  const createPlatformInvoice = useCallback(
    async (input: {
      admin: MerchantAdmin;
      dueDate?: string;
      vatRate?: number;
      customBaseBdt?: number;
      meteredSpendBdt?: number;
      prepaidAppliedBdt?: number;
      billingPeriod?: string;
      modelSource?: 'platform' | 'custom_byok';
    }) => {
      const resp = await apiFetch('/api/platform/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminId: input.admin.id,
          merchantEmail: input.admin.email,
          businessName: input.admin.businessName,
          plan: input.admin.subscriptionPlan,
          dueDate: input.dueDate,
          vatRate: input.vatRate ?? 0.15,
          customBaseBdt: input.customBaseBdt,
          meteredSpendBdt: input.meteredSpendBdt,
          prepaidAppliedBdt: input.prepaidAppliedBdt,
          billingPeriod: input.billingPeriod,
          modelSource: input.modelSource,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; invoice?: PlatformInvoice; error?: string };
      const now = new Date().toISOString();
      const totals = calculateSaasInvoiceTotals(
        input.admin.subscriptionPlan,
        input.vatRate ?? 0.15,
        input.customBaseBdt
      );
      const invoice: PlatformInvoice = data.invoice || {
        id: sanitizeId('inv'),
        adminId: input.admin.id,
        merchantEmail: input.admin.email,
        businessName: input.admin.businessName,
        plan: input.admin.subscriptionPlan,
        ...totals,
        billingPeriod: input.billingPeriod || now.slice(0, 7) + ' PAYG',
        meteredSpendBdt: input.meteredSpendBdt ?? totals.baseAmountBdt,
        prepaidAppliedBdt: input.prepaidAppliedBdt ?? 0,
        modelSource: input.modelSource || 'platform',
        status: 'due',
        dueDate: input.dueDate || new Date(Date.now() + 7 * 86400_000).toISOString(),
        createdAt: now,
        updatedAt: now,
      };
      setPlatformInvoices((prev) => [invoice, ...prev.filter((i) => i.id !== invoice.id)]);
      if (!isSandbox && user && role === 'super_admin') {
        void setDoc(doc(db, 'platform_invoices', invoice.id), stripId(invoice)).catch(() => {});
      }
      return invoice;
    },
    [isSandbox, role, user]
  );

  const payPlatformInvoice = useCallback(
    async (
      invoiceId: string,
      input: { paymentProvider: BillingPaymentProvider; trxId: string }
    ) => {
      const cleanTrx = input.trxId.trim().toUpperCase() || `INV${Date.now().toString().slice(-6)}`;
      const now = new Date().toISOString();
      const resp = await apiFetch(`/api/platform/invoices/${encodeURIComponent(invoiceId)}/pay`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentProvider: input.paymentProvider, trxId: cleanTrx }),
      });
      const data = (await resp.json().catch(() => ({}))) as { invoice?: PlatformInvoice };
      setPlatformInvoices((prev) =>
        prev.map((inv) =>
          inv.id === invoiceId
            ? data.invoice || {
                ...inv,
                status: 'paid',
                paidAt: now,
                paymentProvider: input.paymentProvider,
                trxId: cleanTrx,
                updatedAt: now,
              }
            : inv
        )
      );
      if (!isSandbox && user) {
        void updateDoc(doc(db, 'platform_invoices', invoiceId), {
          status: 'paid',
          paidAt: now,
          paymentProvider: input.paymentProvider,
          trxId: cleanTrx,
          updatedAt: now,
        }).catch(() => {});
      }
      void logAudit({
        action: 'saas_invoice_paid',
        targetType: 'billing',
        targetId: invoiceId,
        summary: `Settled PAYG usage bill ${invoiceId} via ${input.paymentProvider.toUpperCase()} (${cleanTrx})`,
      });
    },
    [isSandbox, logAudit, user]
  );

  const runOverdueAutoSuspend = useCallback(async () => {
    const currentAdmins = isSandbox ? sandboxStore.admins : merchantAdmins;
    const now = new Date().toISOString();
    const res = evaluateOverdueBilling(currentAdmins, platformInvoices, now);
    setPlatformInvoices(res.updatedInvoices);
    if (isSandbox) {
      setSandboxStore((prev) => ({ ...prev, admins: res.updatedAdmins }));
      setMerchantAdmins(res.updatedAdmins);
    } else if (user && role === 'super_admin') {
      setMerchantAdmins(res.updatedAdmins);
      for (const adm of res.updatedAdmins) {
        if (res.overdueAdminIds.includes(adm.id)) {
          void updateDoc(doc(db, 'merchant_admins', adm.id), {
            status: adm.status,
            billingStatus: adm.billingStatus || 'overdue',
            updatedAt: now,
          }).catch(() => {});
        }
      }
      for (const inv of res.updatedInvoices) {
        if (res.overdueInvoiceIds.includes(inv.id)) {
          void updateDoc(doc(db, 'platform_invoices', inv.id), {
            status: 'overdue',
            updatedAt: now,
          }).catch(() => {});
        }
      }
    }
    return {
      suspendedCount: res.overdueAdminIds.length,
      overdueInvoiceCount: res.overdueInvoiceIds.length,
    };
  }, [isSandbox, merchantAdmins, platformInvoices, role, sandboxStore.admins, user]);

  // --- #6 Platform Broadcasts ---
  const savePlatformBroadcast = useCallback(
    async (input: {
      id?: string;
      title: string;
      message: string;
      severity: PlatformBroadcast['severity'];
      targetPlan: PlatformBroadcast['targetPlan'];
      active: boolean;
    }) => {
      const now = new Date().toISOString();
      const existing = input.id ? platformBroadcasts.find((b) => b.id === input.id) : undefined;
      if (existing) {
        const resp = await apiFetch(`/api/platform/broadcasts/${encodeURIComponent(existing.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const data = (await resp.json().catch(() => ({}))) as { broadcast?: PlatformBroadcast };
        const updated = data.broadcast || { ...existing, ...input, updatedAt: now };
        setPlatformBroadcasts((prev) => prev.map((b) => (b.id === existing.id ? updated : b)));
        if (!isSandbox && user && role === 'super_admin') {
          void updateDoc(doc(db, 'platform_broadcasts', existing.id), {
            title: updated.title,
            message: updated.message,
            severity: updated.severity,
            targetPlan: updated.targetPlan,
            active: updated.active,
            updatedAt: now,
          }).catch(() => {});
        }
        return updated;
      }

      const newId = sanitizeId('bc');
      const createdBy = user?.uid || 'sandbox_super';
      const resp = await apiFetch('/api/platform/broadcasts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, id: newId, createdBy }),
      });
      const data = (await resp.json().catch(() => ({}))) as { broadcast?: PlatformBroadcast };
      const created: PlatformBroadcast = data.broadcast || {
        id: newId,
        title: input.title,
        message: input.message,
        severity: input.severity,
        targetPlan: input.targetPlan,
        active: input.active,
        createdBy,
        createdAt: now,
        updatedAt: now,
      };
      setPlatformBroadcasts((prev) => [created, ...prev]);
      if (!isSandbox && user && role === 'super_admin') {
        void setDoc(doc(db, 'platform_broadcasts', created.id), stripId(created)).catch(() => {});
      }
      return created;
    },
    [isSandbox, platformBroadcasts, role, user]
  );

  // --- #7 Cross-Shop Fraud Blacklist Network ---
  const reportPhoneToFraudNetwork = useCallback(
    async (phone: string, reason: string, riskScore = 85) => {
      const resp = await apiFetch('/api/platform/blacklist/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, reason, riskScore }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; entry?: FraudBlacklistEntry; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Failed to report number to fraud network.');
      }
      const now = new Date().toISOString();
      const phoneHash = data.entry?.phoneHash || hashBdPhone(phone);
      const entry: FraudBlacklistEntry = data.entry || {
        phoneHash,
        maskedPhone: maskBdPhone(phone),
        reason,
        riskScore,
        reportCount: 1,
        reportedByShopCount: 1,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      setFraudBlacklist((prev) => {
        const exists = prev.some((b) => b.phoneHash === entry.phoneHash);
        return exists
          ? prev.map((b) => (b.phoneHash === entry.phoneHash ? entry : b))
          : [entry, ...prev];
      });
      if (!isSandbox && user) {
        void setDoc(doc(db, 'fraud_blacklist', entry.phoneHash), entry).catch(() => {});
      }
      void logAudit({
        action: 'fraud_blacklist_reported',
        targetType: 'blacklist',
        targetId: entry.phoneHash.slice(0, 12),
        summary: `Reported ${entry.maskedPhone} to shared fraud blacklist (${reason.slice(0, 80)})`,
      });
      return entry;
    },
    [isSandbox, logAudit, user]
  );

  const updateFraudBlacklistStatus = useCallback(
    async (phoneHash: string, status: FraudBlacklistEntry['status']) => {
      const now = new Date().toISOString();
      await apiFetch(`/api/platform/blacklist/${encodeURIComponent(phoneHash)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }).catch(() => {});
      setFraudBlacklist((prev) =>
        prev.map((b) => (b.phoneHash === phoneHash ? { ...b, status, updatedAt: now } : b))
      );
      if (!isSandbox && user && role === 'super_admin') {
        void updateDoc(doc(db, 'fraud_blacklist', phoneHash), { status, updatedAt: now }).catch(() => {});
      }
    },
    [isSandbox, role, user]
  );

  // --- #8 Support Ticket Desk ---
  const createSupportTicket = useCallback(
    async (input: {
      subject: string;
      category: SupportTicket['category'];
      priority: SupportTicket['priority'];
      initialMessage: string;
    }) => {
      const now = new Date().toISOString();
      const ticketId = sanitizeId('tkt');
      const merchantEmail =
        activeAdminRecord?.email ||
        user?.email ||
        (isSandbox ? 'dhakacraft@gmail.com' : 'merchant@aipraktor.com');
      const businessName = state.workspace.businessName || activeAdminRecord?.businessName || 'Merchant Shop';

      const resp = await apiFetch('/api/platform/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: ticketId,
          ownerId,
          merchantEmail,
          businessName,
          ...input,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ticket?: SupportTicket };
      const ticket: SupportTicket = data.ticket || {
        id: ticketId,
        ownerId,
        merchantEmail,
        businessName,
        subject: input.subject,
        category: input.category,
        priority: input.priority,
        status: 'open',
        replies: [
          {
            id: sanitizeId('rep'),
            senderRole: 'admin',
            senderEmail: merchantEmail,
            message: input.initialMessage,
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      setSupportTickets((prev) => [ticket, ...prev]);
      if (!skipCloudWrites && user) {
        void setDoc(doc(db, 'support_tickets', ticket.id), stripId(ticket)).catch(() => {});
      }
      void logAudit({
        action: 'support_ticket_opened',
        targetType: 'ticket',
        targetId: ticket.id,
        summary: `Opened support ticket "${ticket.subject}" [${ticket.priority.toUpperCase()}]`,
      });
      return ticket;
    },
    [activeAdminRecord, isSandbox, logAudit, ownerId, skipCloudWrites, state.workspace.businessName, user]
  );

  const replySupportTicket = useCallback(
    async (ticketId: string, message: string, nextStatus?: SupportTicket['status']) => {
      const now = new Date().toISOString();
      const senderRole: 'admin' | 'super_admin' = role === 'super_admin' ? 'super_admin' : 'admin';
      const senderEmail =
        user?.email ||
        activeAdminRecord?.email ||
        (senderRole === 'super_admin' ? BOOTSTRAPPED_SUPER_ADMIN_EMAIL : 'dhakacraft@gmail.com');
      const resp = await apiFetch(`/api/platform/tickets/${encodeURIComponent(ticketId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderRole, senderEmail, message, nextStatus }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ticket?: SupportTicket };
      const target = supportTickets.find((t) => t.id === ticketId);
      const replyObj: SupportTicketReply = {
        id: sanitizeId('rep'),
        senderRole,
        senderEmail,
        message,
        createdAt: now,
      };
      const updatedTicket: SupportTicket | undefined =
        data.ticket ||
        (target
          ? {
              ...target,
              status: nextStatus || (senderRole === 'super_admin' && target.status === 'open' ? 'in_progress' : target.status),
              replies: [...target.replies, replyObj].slice(-50),
              updatedAt: now,
            }
          : undefined);
      if (updatedTicket) {
        setSupportTickets((prev) => prev.map((t) => (t.id === ticketId ? updatedTicket : t)));
        if (!isSandbox && user) {
          void updateDoc(doc(db, 'support_tickets', ticketId), {
            status: updatedTicket.status,
            replies: updatedTicket.replies,
            updatedAt: now,
          }).catch(() => {});
        }
        void logAudit({
          action: 'support_ticket_replied',
          targetType: 'ticket',
          targetId: ticketId,
          summary: `Replied on ticket "${updatedTicket.subject}" (status: ${updatedTicket.status})`,
        });
      }
    },
    [activeAdminRecord?.email, isSandbox, logAudit, role, supportTickets, user]
  );

  const updateSupportTicketStatus = useCallback(
    async (ticketId: string, status: SupportTicket['status']) => {
      const now = new Date().toISOString();
      await apiFetch(`/api/platform/tickets/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }).catch(() => {});
      setSupportTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, status, updatedAt: now } : t))
      );
      if (!isSandbox && user) {
        void updateDoc(doc(db, 'support_tickets', ticketId), { status, updatedAt: now }).catch(() => {});
      }
      void logAudit({
        action: 'support_ticket_status_updated',
        targetType: 'ticket',
        targetId: ticketId,
        summary: `Changed ticket ${ticketId} status to ${status}`,
      });
    },
    [isSandbox, logAudit, user]
  );

  // Super Admin read-only snapshot loader for single merchant dashboard/analytics
  const loadAdminSnapshot = useCallback(
    async (
      admin: MerchantAdmin
    ): Promise<{ snapshot: WorkspaceSnapshot | null; notYetSignedIn?: boolean; error?: string }> => {
      if (isSandbox) {
        const snap = sandboxStore.tenants[admin.id] || createEmptyTenantSnapshot(admin.id, admin);
        return { snapshot: snap };
      }
      if (!user || role !== 'super_admin') {
        return { snapshot: null, error: 'Super Admin access required.' };
      }
      if (!admin.linkedUid) {
        return { snapshot: null, notYetSignedIn: true };
      }
      const uid = admin.linkedUid;
      try {
        const wsSnap = await getDoc(doc(db, 'users', uid));
        if (!wsSnap.exists()) {
          return { snapshot: null, notYetSignedIn: true };
        }
        const [prodSnap, custSnap, convSnap, ordSnap, kbSnap, fuSnap, aptSnap, notifSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'products'), limit(2000))),
          getDocs(query(collection(db, 'users', uid, 'customers'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'conversations'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'orders'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'kb'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'followups'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'appointments'), limit(50))),
          getDocs(query(collection(db, 'users', uid, 'notifications'), limit(50))).catch(() => null),
        ]);
        const convs = convSnap.docs
          .map((d) => ({ ...(d.data() as Conversation), id: d.id }))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const msgEntries = await Promise.all(
          convs.slice(0, 20).map(async (cv) => {
            try {
              const mSnap = await getDocs(
                query(collection(db, 'users', uid, 'conversations', cv.id, 'messages'), limit(50))
              );
              const list = mSnap.docs
                .map((md) => ({ ...(md.data() as ChatMessage), id: md.id }))
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
              return [cv.id, list] as const;
            } catch {
              return [cv.id, [] as ChatMessage[]] as const;
            }
          })
        );
        return {
          snapshot: {
            workspace: wsSnap.data() as WorkspaceProfile,
            products: prodSnap.docs.map((d) => ({ ...(d.data() as Product), id: d.id })),
            customers: custSnap.docs.map((d) => ({ ...(d.data() as Customer), id: d.id })),
            conversations: convs,
            messages: Object.fromEntries(msgEntries),
            orders: ordSnap.docs
              .map((d) => ({ ...(d.data() as Order), id: d.id }))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
            kb: kbSnap.docs.map((d) => ({ ...(d.data() as KnowledgeEntry), id: d.id })),
            followups: fuSnap.docs.map((d) => ({ ...(d.data() as FollowUp), id: d.id })),
            appointments: aptSnap.docs.map((d) => ({ ...(d.data() as Appointment), id: d.id })),
            notifications: notifSnap
              ? notifSnap.docs
                  .map((d) => ({ ...(d.data() as AdminNotification), id: d.id }))
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              : [],
            quickReplies: [],
            auditLogs: [],
            channelEvents: [],
            billingRequests: [],
            commentTriggers: [],
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch {
          // Structured error logged
        }
        return { snapshot: null, error: msg };
      }
    },
    [isSandbox, role, sandboxStore.tenants, user]
  );

  // Super Admin: jump into any merchant's full 10-module Admin Panel (read-only on real Firestore)
  const openAdminPanel = useCallback(
    async (admin: MerchantAdmin) => {
      setCloudError(null);
      if (isSandbox) {
        enterSandboxMerchant(admin.id);
        return;
      }
      if (!user || role !== 'super_admin') return;
      setSyncing(true);
      try {
        const res = await loadAdminSnapshot(admin);
        const snap = res.snapshot || createEmptyTenantSnapshot(admin.linkedUid || admin.id, admin);
        setState(snap);
        setInspectedAdmin(admin);
        if (res.error) {
          setCloudError(res.error);
        }
      } finally {
        setSyncing(false);
      }
    },
    [enterSandboxMerchant, isSandbox, loadAdminSnapshot, role, user]
  );

  const exitAdminPanel = useCallback(() => {
    setCloudError(null);
    if (isSandbox) {
      enterSandboxSuperAdmin();
    } else {
      setInspectedAdmin(null);
    }
  }, [enterSandboxSuperAdmin, isSandbox]);

  return {
    user,
    authReady,
    accessState,
    role,
    isSandbox,
    activeAdminRecord,
    inspectedAdmin,
    merchantAdmins: isSandbox ? sandboxStore.admins : merchantAdmins,
    syncing,
    signingIn,
    cloudError,
    authNotice,
    clearAuthMessages: () => {
      setCloudError(null);
      setAuthNotice(null);
    },
    signIn: async (lang: LanguageCode = 'bn') => {
      if (signingIn) return;
      setCloudError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        await signInWithGoogle();
      } catch (err) {
        setCloudError(mapFirebaseAuthError(err, lang));
      } finally {
        setSigningIn(false);
      }
    },
    signInWithEmail: async (email: string, password: string, lang: LanguageCode = 'bn') => {
      if (signingIn) return false;
      setCloudError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        await signInWithEmailPassword(email, password);
        return true;
      } catch (err) {
        setCloudError(mapFirebaseAuthError(err, lang));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    signUpWithEmail: async (email: string, password: string, lang: LanguageCode = 'bn') => {
      if (signingIn) return false;
      setCloudError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        await registerWithEmailPassword(email, password);
        setAuthNotice(
          lang === 'bn'
            ? 'আপনার ইমেইলে একটি যাচাইকরণ লিংক পাঠানো হয়েছে। ইনবক্স (বা স্প্যাম ফোল্ডার) দেখে লিংকটি ক্লিক করুন।'
            : 'A verification link has been sent to your email. Please check your inbox (or spam folder) and verify before continuing.'
        );
        return true;
      } catch (err) {
        setCloudError(mapFirebaseAuthError(err, lang));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    resetPassword: async (email: string, lang: LanguageCode = 'bn') => {
      if (signingIn) return false;
      setCloudError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        await sendPasswordReset(email);
        setAuthNotice(
          lang === 'bn'
            ? 'পাসওয়ার্ড রিসেট করার লিংক আপনার ইমেইলে পাঠানো হয়েছে।'
            : 'A password reset link has been sent to your email address.'
        );
        return true;
      } catch (err) {
        setCloudError(mapFirebaseAuthError(err, lang));
        return false;
      } finally {
        setSigningIn(false);
      }
    },
    resendVerification: async (lang: LanguageCode = 'bn') => {
      if (signingIn) return;
      setCloudError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        await resendCurrentUserVerification();
        setAuthNotice(
          lang === 'bn'
            ? 'নতুন যাচাইকরণ লিংক আবার পাঠানো হয়েছে। অনুগ্রহ করে ইমেইল চেক করুন।'
            : 'A new verification link has been sent. Please check your email inbox.'
        );
      } catch (err) {
        setCloudError(mapFirebaseAuthError(err, lang));
      } finally {
        setSigningIn(false);
      }
    },
    checkEmailVerified: async (lang: LanguageCode = 'bn') => {
      if (signingIn) return;
      setCloudError(null);
      setAuthNotice(null);
      setSigningIn(true);
      try {
        const refreshed = await reloadCurrentUser();
        if (!refreshed) {
          setAccessState('signed_out');
          return;
        }
        setUser(refreshed);
        if (refreshed.emailVerified) {
          await evaluateFirebaseUserAccess(refreshed);
        } else {
          setCloudError(
            lang === 'bn'
              ? 'ইমেইল এখনো যাচাই হয়নি। প্রথমে ইনবক্সের লিংকে ক্লিক করুন, তারপর আবার চেষ্টা করুন।'
              : 'Your email is not verified yet. Please click the verification link in your inbox first, then try again.'
          );
        }
      } catch (err) {
        setCloudError(mapFirebaseAuthError(err, lang));
      } finally {
        setSigningIn(false);
      }
    },
    signOut,
    enterSandboxSuperAdmin,
    enterSandboxMerchant,
    openAdminPanel,
    exitAdminPanel,
    exitSandbox,
    createMerchantAdmin,
    updateMerchantAdmin,
    deleteMerchantAdmin,
    loadAdminSnapshot,
    loadSampleDataForWorkspace,
    ...state,
    notifications: state.notifications || [],
    quickReplies: state.quickReplies || [],
    auditLogs: state.auditLogs || [],
    channelEvents: state.channelEvents || [],
    billingRequests: state.billingRequests || [],
    commentTriggers: state.commentTriggers || [],
    platformInvoices,
    platformBroadcasts,
    fraudBlacklist,
    supportTickets,
    gatewayUsage,
    sandboxTenants: isSandbox ? sandboxStore.tenants : undefined,
    refreshPlatformServices,
    updateWorkspace,
    appendMessage,
    updateConversation,
    createConversation,
    deleteConversation,
    saveProduct,
    saveProductsBatch,
    deduplicateProducts,
    deleteProduct,
    createOrder,
    updateOrder,
    deleteOrder,
    approveOrder,
    saveKb,
    deleteKb,
    saveCustomer,
    saveFollowUp,
    saveAppointment,
    createNotification,
    updateNotification,
    markAllNotificationsRead,
    deleteNotification,
    saveQuickReply,
    deleteQuickReply,
    logAudit,
    submitBillingTopUp,
    syncPendingWebhookEvents,
    decrementCredit,
    saveCommentTrigger,
    deleteCommentTrigger,
    createPlatformInvoice,
    payPlatformInvoice,
    runOverdueAutoSuspend,
    savePlatformBroadcast,
    reportPhoneToFraudNetwork,
    updateFraudBlacklistStatus,
    createSupportTicket,
    replySupportTicket,
    updateSupportTicketStatus,
  };
}
