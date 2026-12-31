import { shoppingRequest } from './utils/catalogShopping';
import { useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell, type SuperAdminTab } from './components/AppShell';
import { AuthGateView } from './components/AuthGateView';
import { SuperAdminView } from './components/SuperAdminView';
import { OverviewView } from './components/OverviewView';
import { InboxView } from './components/InboxView';
import { OrdersView } from './components/OrdersView';
import { InventoryView } from './components/InventoryView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { CrmView } from './components/CrmView';
import { FollowUpsView } from './components/FollowUpsView';
import { AppointmentsView } from './components/AppointmentsView';
import { IntegrationsView } from './components/IntegrationsView';
import { CampaignsView } from './components/CampaignsView';
import { CallLogsView } from './components/CallLogsView';
import { ScriptTemplatesView } from './components/ScriptTemplatesView';
import { NotificationsView } from './components/NotificationsView';
import { AccountingView } from './components/AccountingView';
import { CommentTriggersView } from './components/CommentTriggersView';
import { GoogleInsightsView } from './components/GoogleInsightsView';
import { CustomModelSettingsView } from './components/CustomModelSettingsView';
import { SupportAuditView } from './components/SupportAuditView';
import { AgentSettingsView } from './components/AgentSettingsView';
import { useWorkspaceData } from './hooks/useWorkspaceData';
import { t } from './lib/i18n';
import { calculateOrderTotals, generateOrderNumber } from './utils/commerce';
import { evaluateBillingQuota } from './utils/commerceExtensions';
import { playAlertChime, triggerBrowserPush } from './utils/soundAlerts';
import { isDailySyncDue } from './utils/inventoryDedupe';
import { normalizeMetaCatalogProducts } from './utils/facebookCatalog';
import { draftsToInventoryProducts } from './utils/productApi';
import { apiFetch } from './lib/apiClient';
import type { AdminNotification, LanguageCode, NavTab } from './types';

function WorkspaceApp() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [activeSuperTab, setActiveSuperTab] = useState<SuperAdminTab>('merchants');
  const [agentSubTab, setAgentSubTab] = useState<'wallet' | 'calculator' | 'settings' | 'audit'>('wallet');
  const [lang, setLang] = useState<LanguageCode>('bn');
  const data = useWorkspaceData();

  const isInspectingMerchant = data.role === 'super_admin' && data.inspectedAdmin !== null;
  const effectiveRole = isInspectingMerchant ? 'admin' : data.role;

  // Keep active tab strictly valid for current role
  useEffect(() => {
    if (data.accessState !== 'authorized') return;
    if (effectiveRole === 'super_admin') {
      setActiveTab('super_admin');
    } else if (activeTab === 'super_admin') {
      setActiveTab('overview');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveRole, data.accessState]);

  const handoffCount = data.conversations.filter((c) => c.status === 'human_needed').length;
  const pendingOrdersCount = data.orders.filter(
    (o) => o.status === 'pending' || o.status === 'confirmed'
  ).length;
  const unreadNotificationsCount = data.notifications.filter((n) => n.status === 'unread').length;
  const billingStatus = evaluateBillingQuota(data.workspace);

  // Real-Time Sound & Browser Push Alerts (#6)
  const prevAlertSnapshot = useRef<{ unread: number; handoff: number; tenantKey: string } | null>(null);
  useEffect(() => {
    if (data.accessState !== 'authorized') {
      prevAlertSnapshot.current = null;
      return;
    }
    const key = data.workspace.widgetKey || data.workspace.ownerId;
    const prev = prevAlertSnapshot.current;
    if (!prev || prev.tenantKey !== key) {
      prevAlertSnapshot.current = { unread: unreadNotificationsCount, handoff: handoffCount, tenantKey: key };
      return;
    }

    const soundOn = data.workspace.soundAlertsEnabled !== false;
    const pushOn = Boolean(data.workspace.pushAlertsEnabled);

    if (unreadNotificationsCount > prev.unread) {
      if (soundOn) playAlertChime('fraud');
      if (pushOn) {
        triggerBrowserPush(
          t(lang, 'RUcommerce: নতুন ফ্রড/অর্ডার অ্যালার্ট!', 'RUcommerce: New Fraud / Order Alert!'),
          t(
            lang,
            'ঝুঁকিপূর্ণ অর্ডার রিভিউয়ের জন্য নোটিফিকেশনে অপেক্ষা করছে।',
            'A held order alert needs your review in Notifications.'
          )
        );
      }
    } else if (handoffCount > prev.handoff) {
      if (soundOn) playAlertChime('handoff');
      if (pushOn) {
        triggerBrowserPush(
          t(lang, 'RUcommerce: কাস্টমার হ্যান্ডঅফ প্রয়োজন', 'RUcommerce: Human Agent Requested'),
          t(lang, 'ইনবক্সে একজন কাস্টমারের সাথে কথা বলুন।', 'A customer escalation awaits in AI Inbox.')
        );
      }
    }

    prevAlertSnapshot.current = { unread: unreadNotificationsCount, handoff: handoffCount, tenantKey: key };
  }, [
    data.accessState,
    data.workspace.ownerId,
    data.workspace.pushAlertsEnabled,
    data.workspace.soundAlertsEnabled,
    data.workspace.widgetKey,
    handoffCount,
    lang,
    unreadNotificationsCount,
  ]);

  // Auto-rehydrate shop catalog, KB, and Firestore channel settings (+ encrypted token backups) on server activation/change
  const rehydratedChannelsRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      data.accessState !== 'authorized' ||
      effectiveRole !== 'admin' ||
      isInspectingMerchant ||
      !data.workspace.widgetKey
    ) {
      return;
    }

    const widgetKey = data.workspace.widgetKey;
    const channelDigest = JSON.stringify({
      widgetKey,
      channels: data.workspace.channels || {},
    });

    if (rehydratedChannelsRef.current !== channelDigest && data.workspace.channels) {
      rehydratedChannelsRef.current = channelDigest;
      void apiFetch('/api/integrations/channels/rehydrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          businessName: data.workspace.businessName,
          channels: data.workspace.channels,
        }),
      }).catch(() => {});
    }

    const timer = setTimeout(() => {
      void apiFetch('/api/integrations/sync-shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetKey,
          businessName: data.workspace.businessName,
          agentTone: data.workspace.agentTone,
          fraudThreshold: data.workspace.fraudThreshold,
          adminReviewEnabled: Boolean(data.workspace.adminReviewEnabled),
          defaultLang: data.workspace.defaultLang,
          deliveryInsideDhaka: data.workspace.deliveryInsideDhaka,
          deliveryOutsideDhaka: data.workspace.deliveryOutsideDhaka,
          allowedDomain: data.workspace.allowedDomain || '',
          products: data.products,
          knowledgeBase: data.kb,
        }),
      }).catch(() => {});
    }, 500);

    return () => clearTimeout(timer);
  }, [
    data.accessState,
    data.kb,
    data.products,
    data.workspace.agentTone,
    data.workspace.fraudThreshold,
    data.workspace.adminReviewEnabled,
    data.workspace.allowedDomain,
    data.workspace.businessName,
    data.workspace.channels,
    data.workspace.defaultLang,
    data.workspace.deliveryInsideDhaka,
    data.workspace.deliveryOutsideDhaka,
    data.workspace.widgetKey,
    effectiveRole,
    isInspectingMerchant,
  ]);

  const syncWebhookRef = useRef(data.syncPendingWebhookEvents);
  useEffect(() => { syncWebhookRef.current = data.syncPendingWebhookEvents; }, [data.syncPendingWebhookEvents]);

  // Sync queued social webhooks into inbox / notifications on activation and every 20 seconds (#1)
  useEffect(() => {
    if (
      data.accessState !== 'authorized' ||
      effectiveRole !== 'admin' ||
      isInspectingMerchant ||
      !data.workspace.widgetKey
    ) {
      return;
    }
    const key = data.workspace.widgetKey;
    void syncWebhookRef.current(key);
    const intervalId = setInterval(() => {
      void syncWebhookRef.current(key);
    }, 20_000);
    return () => clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.accessState, effectiveRole, isInspectingMerchant, data.workspace.widgetKey]);

  // Daily 1-time automatic Facebook Catalog sync when enabled & catalog/token is stored
  const autoCatalogSyncRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      data.accessState !== 'authorized' ||
      effectiveRole !== 'admin' ||
      data.inspectedAdmin ||
      !data.workspace.widgetKey
    ) {
      return;
    }
    const fbCfg = data.workspace.channels?.facebook_page;
    const hasFbConfig = Boolean(fbCfg?.catalogId || fbCfg?.secretConfigured);
    const interval = data.workspace.productApiSyncInterval || (fbCfg?.autoSyncCatalog ? '24h' : 'manual');
    if (!hasFbConfig || !isDailySyncDue(data.workspace.productApiLastSyncAt, interval)) {
      return;
    }
    const runKey = `${data.workspace.widgetKey}:${data.workspace.productApiLastSyncAt || 'never'}`;
    if (autoCatalogSyncRef.current === runKey) return;
    autoCatalogSyncRef.current = runKey;

    let cancelled = false;
    void (async () => {
      try {
        const resp = await apiFetch('/api/integrations/facebook-catalog/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey: data.workspace.widgetKey,
            pageId: fbCfg?.accountId || undefined,
            catalogId: fbCfg?.catalogId || undefined,
          }),
        });
        if (!resp.ok || cancelled) return;
        const payload = await resp.json();
        if (payload?.mode !== 'live' || !Array.isArray(payload?.products) || payload.products.length === 0) return;
        const drafts = normalizeMetaCatalogProducts(payload.products);
        if (drafts.length === 0 || cancelled) return;
        const mapped = draftsToInventoryProducts(drafts, data.workspace.ownerId);
        const batchRes = await data.saveProductsBatch(mapped);
        await data.updateWorkspace({ productApiLastSyncAt: new Date().toISOString() });
        await apiFetch('/api/integrations/sync-shop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            widgetKey: data.workspace.widgetKey,
            businessName: data.workspace.businessName,
            agentTone: data.workspace.agentTone,
            defaultLang: data.workspace.defaultLang,
            deliveryInsideDhaka: data.workspace.deliveryInsideDhaka,
            deliveryOutsideDhaka: data.workspace.deliveryOutsideDhaka,
            allowedDomain: data.workspace.allowedDomain || '',
            products: batchRes.nextProducts,
            knowledgeBase: data.kb,
          }),
        });
      } catch {
        // Silent background retry next interval
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    data.accessState,
    data.inspectedAdmin,
    data.kb,
    data.saveProductsBatch,
    data.updateWorkspace,
    data.workspace.agentTone,
    data.workspace.allowedDomain,
    data.workspace.businessName,
    data.workspace.channels?.facebook_page,
    data.workspace.defaultLang,
    data.workspace.deliveryInsideDhaka,
    data.workspace.deliveryOutsideDhaka,
    data.workspace.ownerId,
    data.workspace.productApiLastSyncAt,
    data.workspace.productApiSyncInterval,
    data.workspace.widgetKey,
    effectiveRole,
  ]);

  if (data.accessState !== 'authorized') {
    return (
      <AuthGateView
        accessState={data.accessState}
        lang={lang}
        onToggleLang={setLang}
        user={data.user}
        activeAdminRecord={data.activeAdminRecord}
        cloudError={data.cloudError}
        authNotice={data.authNotice}
        signingIn={data.signingIn}
        onClearAuthMessages={data.clearAuthMessages}
        onSignIn={() => void data.signIn(lang)}
        onSignInEmail={(email, password) => data.signInWithEmail(email, password, lang)}
        onResetPassword={(email) => data.resetPassword(email, lang)}
        onResendVerification={() => data.resendVerification(lang)}
        onCheckEmailVerified={() => data.checkEmailVerified(lang)}
        onSignOut={() => void data.signOut()}
        onEnterSandboxSuper={() => {
          data.enterSandboxSuperAdmin();
          setActiveTab('super_admin');
        }}
        onEnterSandboxMerchant={() => {
          data.enterSandboxMerchant();
          setActiveTab('overview');
        }}
      />
    );
  }

  const handleApproveNotificationOrder = async (
    notif: AdminNotification,
    advanceProof?: { provider: 'bkash' | 'nagad'; trxId: string }
  ) => {
    const matches = data.products.filter(p => notif.productId
      ? p.id === notif.productId : p.name.toLowerCase() === notif.productName?.toLowerCase());
    const matchedProd = matches.length === 1 ? matches[0] : undefined;
    const qty = notif.quantity || 0;
    const addr = notif.address?.trim();
    const sizes = matchedProd?.sizes?.split(/[,/|]/).map(s => s.trim()).filter(Boolean) || [];
    if (!matchedProd || !Number.isInteger(qty) || qty < 1 || qty > matchedProd.stock ||
        !addr || !notif.phone?.trim() || !notif.customerName?.trim() || shoppingRequest(notif.customerName) ||
        (sizes.length > 1 && !sizes.includes(notif.size || '')) ||
        !['unread', 'read'].includes(notif.status)) {
      throw new Error(lang === 'bn' ? 'পণ্য, স্টক, সাইজ ও ক্রেতার তথ্য যাচাই করুন।' : 'Check the exact product, stock, size and buyer details.');
    }
    const totals = calculateOrderTotals(
      matchedProd?.price || 0,
      qty,
      addr,
      data.workspace.deliveryInsideDhaka,
      data.workspace.deliveryOutsideDhaka
    );
    const orderNum = generateOrderNumber(data.orders.length);
    await data.approveOrder(notif, {
      orderNumber: orderNum,
      customerId: '',
      customerName: notif.customerName,
      phone: notif.phone,
      address: addr,
      itemsSummary: [matchedProd.name, notif.size, '×', qty].filter(Boolean).join(' '),
      productId: matchedProd?.id || '',
      quantity: qty,
      subtotal: totals.subtotal,
      deliveryCharge: totals.deliveryCharge,
      totalAmount: totals.totalAmount,
      status: 'pending',
      courierProvider: 'none',
      trackingId: '',
      paymentMethod: advanceProof ? advanceProof.provider : 'cod',
      advancePaymentStatus: advanceProof ? 'verified' : 'none',
      advanceTrxId: advanceProof?.trxId || '',
      fraudScore: notif.successRate,
      sourceChannel: notif.sourceChannel || 'messenger',
    });
  };

  const isFreshShop =
    data.products.length === 0 &&
    data.orders.length === 0 &&
    data.conversations.length === 0;

  return (
    <AppShell
      activeTab={activeTab === 'super_admin' && effectiveRole !== 'super_admin' ? 'overview' : activeTab}
      onSelectTab={setActiveTab}
      activeSuperTab={activeSuperTab}
      onSelectSuperTab={setActiveSuperTab}
      agentSubTab={agentSubTab}
      onSelectAgentSubTab={setAgentSubTab}
      lang={lang}
      onToggleLang={setLang}
      businessName={
        data.inspectedAdmin?.businessName ||
        (effectiveRole === 'admin' ? data.activeAdminRecord?.businessName : undefined) ||
        data.workspace.businessName
      }
      handoffCount={handoffCount}
      pendingOrdersCount={pendingOrdersCount}
      notifications={data.notifications}
      unreadNotificationsCount={unreadNotificationsCount}
      onMarkNotificationRead={(id) => data.updateNotification(id, { status: 'read' })}
      onMarkAllNotificationsRead={data.markAllNotificationsRead}
      onApproveNotificationOrder={handleApproveNotificationOrder}
      onRejectNotification={(id) => data.updateNotification(id, { status: 'rejected' })}
      soundAlertsEnabled={data.workspace.soundAlertsEnabled !== false}
      onToggleSoundAlerts={() =>
        void data.updateWorkspace({ soundAlertsEnabled: !(data.workspace.soundAlertsEnabled !== false) })
      }
      lowCreditWarning={effectiveRole === 'admin' && billingStatus.lowCreditWarning}
      creditsRemaining={billingStatus.remaining}
      platformBroadcasts={data.platformBroadcasts}
      subscriptionPlan={data.workspace.subscriptionPlan || 'payg'}
      brandAppName={data.workspace.brandAppName || 'RUcommerce'}
      brandLogoUrl={data.workspace.widgetLogoUrl || '/favicon.ico'}
      user={data.user}
      role={effectiveRole}
      isSandbox={data.isSandbox}
      isInspectingMerchant={isInspectingMerchant}
      activeEmail={
        data.inspectedAdmin?.email ||
        data.activeAdminRecord?.email ||
        data.user?.email ||
        (data.isSandbox ? 'bongosoftwarebd@gmail.com (demo)' : '')
      }
      onSignOut={() => void data.signOut()}
      onBackToSuperSandbox={() => {
        data.exitAdminPanel();
        setActiveTab('super_admin');
      }}
    >
      {data.cloudError && (
        <div className="mb-4 px-4 py-3 rounded-2xl bg-[#f9dedc] text-[#b3261e] text-xs">
          {data.cloudError}
        </div>
      )}

      {isInspectingMerchant && data.inspectedAdmin && (
        <div className="mb-5 px-5 py-3.5 rounded-2xl bg-[#eef2f8] border border-[#d3e3fd] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#041e49] truncate">
              {t(
                lang,
                `সুপার অ্যাডমিন ভিউ: ${data.inspectedAdmin.businessName} (${data.inspectedAdmin.email})`,
                `Super Admin View: ${data.inspectedAdmin.businessName} (${data.inspectedAdmin.email})`
              )}
            </p>
            <p className="text-xs text-[#444746] mt-0.5">
              {data.inspectedAdmin.linkedUid
                ? t(
                    lang,
                    'লাইভ শপ ডাটা রিড-অনলি মোডে দেখানো হচ্ছে। এখানের পরিবর্তনগুলো শুধু লোকাল প্রিভিউতে থাকবে।',
                    'Showing live shop data in read-only mode. Any test changes here stay local only.'
                  )
                : t(
                    lang,
                    'এই শপ এখনও প্রথমবার Google দিয়ে লগইন করেনি—প্রথম লগইনের পর লাইভ ডাটা এখানে সিঙ্ক হবে।',
                    'This shop has not signed in with Google yet—live data syncs after its first sign-in.'
                  )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              data.exitAdminPanel();
              setActiveTab('super_admin');
            }}
            className="px-4 py-2 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#d3e3fd] text-[#0b57d0] text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            {t(lang, 'সুপার অ্যাডমিনে ফিরুন', 'Back to Super Admin')}
          </button>
        </div>
      )}

      {isFreshShop && effectiveRole === 'admin' && activeTab === 'overview' && (
        <div className="mb-5 px-5 py-4 rounded-3xl bg-[#eef2f8] border border-[#d3e3fd] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[#041e49]">
              {t(lang, 'আপনার নতুন ই-কমার্স ওয়ার্কস্পেস প্রস্তুত!', 'Your isolated e-commerce workspace is ready!')}
            </p>
            <p className="text-xs text-[#444746] mt-0.5">
              {t(
                lang,
                'ইনভেন্টরি বা ইন্টিগ্রেশন থেকে নিজের প্রোডাক্ট API যুক্ত করুন, অথবা টেস্ট করার জন্য নমুনা ডাটা লোড করুন।',
                'Add your own products or connect your Product API under Integrations, or load sample data to test.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void data.loadSampleDataForWorkspace()}
            className="px-4 py-2 rounded-full bg-white border border-[#c4c7c5] hover:bg-[#d3e3fd] text-[#0b57d0] text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
          >
            {t(lang, 'নমুনা ডাটা লোড করুন', 'Load Sample Data')}
          </button>
        </div>
      )}

      {effectiveRole === 'super_admin' ? (
        <SuperAdminView
          lang={lang}
          admins={data.merchantAdmins}
          isSandbox={data.isSandbox}
          activeUid={data.user?.uid || 'sandbox_super'}
          activeEmail={data.user?.email || (data.isSandbox ? 'bongosoftwarebd@gmail.com' : '')}
          activeSuperTab={activeSuperTab}
          onSelectSuperTab={setActiveSuperTab}
          sandboxTenants={data.sandboxTenants}
          platformInvoices={data.platformInvoices}
          platformBroadcasts={data.platformBroadcasts}
          fraudBlacklist={data.fraudBlacklist}
          supportTickets={data.supportTickets}
          gatewayUsage={data.gatewayUsage}
          onCreateAdmin={data.createMerchantAdmin}
          onUpdateAdmin={data.updateMerchantAdmin}
          onDeleteAdmin={data.deleteMerchantAdmin}
          onOpenAdminPanel={async (admin) => {
            await data.openAdminPanel(admin);
            setActiveTab('overview');
          }}
          onLoadSnapshot={data.loadAdminSnapshot}
          onCreatePlatformInvoice={data.createPlatformInvoice}
          onPayPlatformInvoice={data.payPlatformInvoice}
          onRunOverdueAutoSuspend={data.runOverdueAutoSuspend}
          onSavePlatformBroadcast={data.savePlatformBroadcast}
          onUpdateBlacklistStatus={data.updateFraudBlacklistStatus}
          onReplySupportTicket={data.replySupportTicket}
          onUpdateSupportTicketStatus={data.updateSupportTicketStatus}
        />
      ) : (
        <>
          {activeTab === 'overview' && (
            <OverviewView
              lang={lang}
              workspace={data.workspace}
              products={data.products}
              conversations={data.conversations}
              orders={data.orders}
              followups={data.followups}
              appointments={data.appointments}
              onNavigate={setActiveTab}
            />
          )}

      {activeTab === 'inbox' && (
        <InboxView
          lang={lang}
          workspace={data.workspace}
          products={data.products}
          kb={data.kb}
          conversations={data.conversations}
          messages={data.messages}
          quickReplies={data.quickReplies}
          ordersCount={data.orders.length}
          onAppendMessage={data.appendMessage}
          onUpdateConversation={data.updateConversation}
          onCreateConversation={data.createConversation}
          onCreateOrder={data.createOrder}
          onCreateAppointment={data.saveAppointment}
          onCreateNotification={data.createNotification}
          onSaveQuickReply={data.saveQuickReply}
          onDeleteQuickReply={data.deleteQuickReply}
          onDeleteConversation={data.deleteConversation}
          onDecrementCredit={data.decrementCredit}
        />
      )}

      {activeTab === 'orders' && (
        <OrdersView
          lang={lang}
          workspace={data.workspace}
          orders={data.orders}
          products={data.products}
          onDeleteOrder={data.deleteOrder}
          reviewCount={data.notifications.filter(n => (n.type === 'order_hold' || n.type === 'fraud_alert') &&
            (n.status === 'unread' || n.status === 'read')).length}
          onReview={() => setActiveTab('notifications')}
          fraudBlacklist={data.fraudBlacklist}
          onCreateOrder={data.createOrder}
          onUpdateOrder={data.updateOrder}
          onUpdateWorkspace={data.updateWorkspace}
          onCreateNotification={data.createNotification}
          onReportFraudBlacklist={async (phone, reason, score) => {
            await data.reportPhoneToFraudNetwork(phone, reason, score);
          }}
        />
      )}

      {activeTab === 'inventory' && (
        <InventoryView
          lang={lang}
          workspace={data.workspace}
          products={data.products}
          kb={data.kb}
          onSaveProduct={data.saveProduct}
          onSaveProductsBatch={data.saveProductsBatch}
          onDeduplicateProducts={data.deduplicateProducts}
          onUpdateWorkspace={data.updateWorkspace}
          onDeleteProduct={data.deleteProduct}
          onNavigateToIntegrations={() => setActiveTab('integrations')}
        />
      )}

      {activeTab === 'accounting' && (
        <AccountingView
          lang={lang}
          orders={data.orders}
          products={data.products}
          onUpdateOrder={data.updateOrder}
        />
      )}

      {activeTab === 'comment_triggers' && (
        <CommentTriggersView
          lang={lang}
          workspace={data.workspace}
          products={data.products}
          triggers={data.commentTriggers}
          onSaveTrigger={data.saveCommentTrigger}
          onDeleteTrigger={data.deleteCommentTrigger}
        />
      )}

      {activeTab === 'google_insights' && (
        <GoogleInsightsView
          lang={lang}
          ownerId={data.workspace.ownerId}
          isSandbox={data.isSandbox}
          canPersist={!data.inspectedAdmin}
          activeEmail={
            data.inspectedAdmin?.email ||
            data.activeAdminRecord?.email ||
            data.user?.email ||
            undefined
          }
          businessName={
            data.inspectedAdmin?.businessName ||
            (effectiveRole === 'admin' ? data.activeAdminRecord?.businessName : undefined) ||
            data.workspace.businessName
          }
          orders={data.orders}
          products={data.products}
        />
      )}

      {activeTab === 'custom_model' && (
        <CustomModelSettingsView
          lang={lang}
          workspace={data.workspace}
          activeAdminRecord={data.inspectedAdmin || data.activeAdminRecord}
          onUpdateWorkspace={data.updateWorkspace}
        />
      )}

      {activeTab === 'kb' && (
        <KnowledgeBaseView
          lang={lang}
          entries={data.kb}
          onSave={data.saveKb}
          onDelete={data.deleteKb}
        />
      )}

      {activeTab === 'crm' && (
        <CrmView
          lang={lang}
          customers={data.customers}
          orders={data.orders}
          onSaveCustomer={data.saveCustomer}
        />
      )}

      {activeTab === 'followups' && (
        <FollowUpsView
          lang={lang}
          workspace={data.workspace}
          followups={data.followups}
          conversations={data.conversations}
          messages={data.messages}
          onSave={data.saveFollowUp}
        />
      )}

      {activeTab === 'appointments' && (
        <AppointmentsView
          lang={lang}
          appointments={data.appointments}
          onSave={data.saveAppointment}
        />
      )}

      {activeTab === 'integrations' && (
        <IntegrationsView
          lang={lang}
          workspace={data.workspace}
          products={data.products}
          kb={data.kb}
          onUpdateWorkspace={data.updateWorkspace}
          onSaveProduct={data.saveProduct}
          onSaveProductsBatch={data.saveProductsBatch}
          onSyncPendingWebhooks={data.syncPendingWebhookEvents}
          onNavigate={setActiveTab}
          onPushToInbox={async (input) => {
            const conv = await data.createConversation({
              customerName: input.customerName,
              channel: input.channel,
              initialMessage: input.incomingText,
            });
            await data.appendMessage(
              conv.id,
              {
                sender: 'ai',
                type: 'text',
                text: input.aiReply,
              },
              {
                status: input.needsHumanTransfer ? 'human_needed' : 'ai_active',
              }
            );
          }}
        />
      )}

      {activeTab === 'campaigns' && (
        <CampaignsView
          lang={lang}
          workspace={data.workspace}
          orders={data.orders}
          customers={data.customers}
          onUpdateWorkspace={data.updateWorkspace}
        />
      )}

      {activeTab === 'call_logs' && (
        <CallLogsView
          lang={lang}
          workspace={data.workspace}
          orders={data.orders}
          products={data.products}
          onCreateOrder={data.createOrder}
          onUpdateOrder={data.updateOrder}
          onUpdateWorkspace={data.updateWorkspace}
        />
      )}

      {activeTab === 'script_templates' && (
        <ScriptTemplatesView
          lang={lang}
          workspace={data.workspace}
          onUpdateWorkspace={data.updateWorkspace}
        />
      )}

      {activeTab === 'notifications' && (
        <NotificationsView
          lang={lang}
          workspace={data.workspace}
          notifications={data.notifications}
          onApproveOrder={handleApproveNotificationOrder}
          onReject={(id) => data.updateNotification(id, { status: 'rejected' })}
          onMarkRead={(id) => data.updateNotification(id, { status: 'read' })}
          onMarkAllRead={data.markAllNotificationsRead}
          onDelete={data.deleteNotification}
        />
      )}

      {activeTab === 'support_audit' && (
        <SupportAuditView
          lang={lang}
          auditLogs={data.auditLogs}
          tickets={data.supportTickets}
          ownerId={data.workspace.ownerId}
          onCreateTicket={data.createSupportTicket}
          onReplyTicket={data.replySupportTicket}
        />
      )}

      {activeTab === 'agent' && (
        <AgentSettingsView
          lang={lang}
          workspace={data.workspace}
          isSandbox={data.isSandbox}
          canPersist={!data.inspectedAdmin}
          customModelAllowed={data.activeAdminRecord?.customModelKeyAllowed !== false}
          auditLogs={data.auditLogs}
          billingRequests={data.billingRequests}
          platformInvoices={data.platformInvoices}
          onPayPlatformInvoice={data.payPlatformInvoice}
          onUpdateWorkspace={data.updateWorkspace}
          onSubmitBillingTopUp={data.submitBillingTopUp}
          activeSubTab={agentSubTab}
          onSelectSubTab={setAgentSubTab}
        />
      )}
        </>
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
